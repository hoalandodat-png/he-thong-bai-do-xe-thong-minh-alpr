from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from .vn_plate import NormalizedPlate


@dataclass(frozen=True)
class FrameObservation:
    """Một quan sát biển số hợp lệ trên 1 frame thuộc cùng track_id."""

    timestamp: float
    plate: NormalizedPlate
    det_conf: float
    panorama_frame: Any
    crop_frame: Any


@dataclass(frozen=True)
class VotedGateEvent:
    """Sự kiện cổng vào/ra đã chốt qua Best-Frame Majority Voting & vượt qua Cooldown 15s."""

    event_id: str
    camera_id: str
    track_id: int
    captured_at_ts: float
    plate: NormalizedPlate
    det_conf: float
    voted_frames: int
    top_candidates: list[dict[str, Any]]
    best_panorama_frame: Any
    best_crop_frame: Any


@dataclass
class _TrackBuffer:
    first_seen_ts: float
    last_seen_ts: float
    emitted: bool = False
    observations: list[FrameObservation] = field(default_factory=list)


class GateVotingTracker:
    """
    Thực thi ADR-004:
    1. Gom nhóm theo (camera_id, track_id) trong cửa sổ vote_window_sec (1.2s) hoặc đủ vote_min_frames (5 frames).
    2. Bầu chọn biển số theo tổng trọng số ocr_conf (Weighted Majority Voting), lấy Top 3 candidates.
    3. Trích xuất Best-frame (frame có ocr_conf cao nhất của biển số thắng cuộc).
    4. Khóa Cooldown 15 giây cho (camera_id, plate_normalized) để chống bắn trùng sự kiện.
    """

    def __init__(
        self,
        vote_window_sec: float = 1.2,
        vote_min_frames: int = 5,
        cooldown_sec: float = 15.0,
        track_ttl_sec: float = 30.0,
    ) -> None:
        self.vote_window_sec = vote_window_sec
        self.vote_min_frames = max(1, vote_min_frames)
        self.cooldown_sec = cooldown_sec
        self.track_ttl_sec = max(track_ttl_sec, cooldown_sec * 2)

        self._buffers: dict[tuple[str, int], _TrackBuffer] = {}
        self._cooldowns: dict[tuple[str, str], float] = {}

    def observe(
        self,
        camera_id: str,
        track_id: int,
        timestamp: float,
        plate: NormalizedPlate,
        det_conf: float,
        panorama_frame: Any,
        crop_frame: Any,
    ) -> VotedGateEvent | None:
        self._gc(timestamp)
        key = (camera_id, track_id)
        buf = self._buffers.get(key)

        if buf is None:
            buf = _TrackBuffer(first_seen_ts=timestamp, last_seen_ts=timestamp)
            self._buffers[key] = buf

        buf.last_seen_ts = timestamp
        if buf.emitted:
            return None

        buf.observations.append(
            FrameObservation(
                timestamp=timestamp,
                plate=plate,
                det_conf=det_conf,
                panorama_frame=panorama_frame,
                crop_frame=crop_frame,
            )
        )

        elapsed = timestamp - buf.first_seen_ts
        if len(buf.observations) >= self.vote_min_frames or elapsed >= self.vote_window_sec:
            return self._finalize_buffer(camera_id, track_id, buf, timestamp)

        return None

    def flush_ready(self, now_ts: float) -> list[VotedGateEvent]:
        """
        Chốt các track đã hết cửa sổ vote_window_sec (ví dụ xe chạy nhanh chỉ ghi được 2-4 frame rồi rời vùng ROI).
        """
        emitted_events: list[VotedGateEvent] = []
        for (camera_id, track_id), buf in list(self._buffers.items()):
            if not buf.emitted and buf.observations:
                if (now_ts - buf.first_seen_ts) >= self.vote_window_sec:
                    ev = self._finalize_buffer(camera_id, track_id, buf, now_ts)
                    if ev is not None:
                        emitted_events.append(ev)
        self._gc(now_ts)
        return emitted_events

    def is_in_cooldown(self, camera_id: str, plate_normalized: str, now_ts: float) -> bool:
        last_ts = self._cooldowns.get((camera_id, plate_normalized))
        if last_ts is None:
            return False
        return (now_ts - last_ts) < self.cooldown_sec

    def _finalize_buffer(
        self, camera_id: str, track_id: int, buf: _TrackBuffer, now_ts: float
    ) -> VotedGateEvent | None:
        buf.emitted = True
        if not buf.observations:
            return None

        grouped: dict[str, list[FrameObservation]] = defaultdict(list)
        for obs in buf.observations:
            grouped[obs.plate.plate_normalized].append(obs)

        # Xếp hạng theo: (tổng ocr_conf, số frame xuất hiện, max ocr_conf)
        ranked = sorted(
            grouped.items(),
            key=lambda item: (
                sum(o.plate.ocr_conf for o in item[1]),
                len(item[1]),
                max(o.plate.ocr_conf for o in item[1]),
            ),
            reverse=True,
        )

        winning_norm, winning_obs_list = ranked[0]

        # Kiểm tra Cooldown 15s tại cùng camera cổng
        if self.is_in_cooldown(camera_id, winning_norm, now_ts):
            return None

        self._cooldowns[(camera_id, winning_norm)] = now_ts

        # Chọn Best-frame có ocr_conf cao nhất (ưu tiên thêm det_conf nếu bằng nhau)
        best_obs = max(
            winning_obs_list,
            key=lambda o: (o.plate.ocr_conf, o.det_conf),
        )

        top_candidates = [
            {
                "plate_normalized": norm_code,
                "ocr_conf": round(max(o.plate.ocr_conf for o in obs_group), 4),
            }
            for norm_code, obs_group in ranked[:3]
        ]

        return VotedGateEvent(
            event_id=str(uuid.uuid4()),
            camera_id=camera_id,
            track_id=track_id,
            captured_at_ts=best_obs.timestamp,
            plate=best_obs.plate,
            det_conf=round(best_obs.det_conf, 4),
            voted_frames=len(buf.observations),
            top_candidates=top_candidates,
            best_panorama_frame=best_obs.panorama_frame,
            best_crop_frame=best_obs.crop_frame,
        )

    def _gc(self, now_ts: float) -> None:
        expired_tracks = [
            k for k, b in self._buffers.items() if (now_ts - b.last_seen_ts) > self.track_ttl_sec
        ]
        for k in expired_tracks:
            del self._buffers[k]

        expired_cd = [
            k for k, ts in self._cooldowns.items() if (now_ts - ts) >= self.cooldown_sec * 2
        ]
        for k in expired_cd:
            del self._cooldowns[k]
