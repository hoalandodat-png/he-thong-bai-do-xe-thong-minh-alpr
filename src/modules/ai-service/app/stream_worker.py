from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Sequence

from .alpr_pipeline import AlprPipeline, PlateDetection
from .config import Settings
from .slot_monitor import (
    OnnxVehicleDetector,
    SlotFrameDecision,
    SlotPolygon,
    SlotStateMonitor,
    VehicleDetection,
)
from .storage import (
    MinioEvidenceStorage,
    build_incident_snapshot_key,
    encode_resized_jpeg,
)
from .voting_tracker import GateVotingTracker, VotedGateEvent
from .webhook_client import BackendWebhookClient

logger = logging.getLogger(__name__)


def _box_iou(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    ix1, iy1 = max(a[0], b[0]), max(a[1], b[1])
    ix2, iy2 = min(a[2], b[2]), min(a[3], b[3])
    iw, ih = max(0, ix2 - ix1), max(0, iy2 - iy1)
    inter = float(iw * ih)
    if inter <= 0:
        return 0.0
    area_a = float(max(1, (a[2] - a[0]) * (a[3] - a[1])))
    area_b = float(max(1, (b[2] - b[0]) * (b[3] - b[1])))
    return inter / (area_a + area_b - inter)


class LightweightBoxTracker:
    """
    Bộ gán track_id nhẹ theo IoU giữa các frame liên tiếp (dùng song hành hoặc fallback cho ByteTrack).
    Đảm bảo cùng 1 xe di chuyển qua cổng giữ nguyên track_id ổn định cho GateVotingTracker.
    """

    def __init__(self, iou_threshold: float = 0.25, max_idle_sec: float = 2.0) -> None:
        self.iou_threshold = iou_threshold
        self.max_idle_sec = max_idle_sec
        self._next_id = 1
        self._tracks: dict[int, tuple[tuple[int, int, int, int], float]] = {}

    def assign(
        self, detections: list[PlateDetection], now_ts: float
    ) -> list[PlateDetection]:
        stale = [
            tid for tid, (_, last_ts) in self._tracks.items() if (now_ts - last_ts) > self.max_idle_sec
        ]
        for tid in stale:
            del self._tracks[tid]

        assigned: list[PlateDetection] = []
        used_tids: set[int] = set()

        for det in detections:
            best_tid: int | None = None
            best_score = self.iou_threshold
            for tid, (prev_bbox, _) in self._tracks.items():
                if tid in used_tids:
                    continue
                score = _box_iou(det.bbox, prev_bbox)
                if score >= best_score:
                    best_score = score
                    best_tid = tid

            if best_tid is None:
                best_tid = self._next_id
                self._next_id += 1

            used_tids.add(best_tid)
            self._tracks[best_tid] = (det.bbox, now_ts)
            assigned.append(
                PlateDetection(bbox=det.bbox, confidence=det.confidence, track_id=best_tid)
            )
        return assigned


@dataclass(frozen=True)
class CameraStreamConfig:
    camera_id: str
    camera_type: str  # "ENTRY" | "EXIT" | "OVERVIEW"
    rtsp_url: str
    zone_id: str | None = None
    hint_vehicle_type: str | None = None
    target_fps: float = 10.0
    slots_polygons: list[dict[str, Any]] | None = None


class CameraStreamWorker:
    """
    Worker chạy trên luồng riêng cho từng camera:
    - Tự động kết nối lại (auto-reconnect exponential backoff: 1s -> 2s -> 4s ... tối đa 30s) khi rớt luồng RTSP.
    - Gửi heartbeat định kỳ mỗi 30 giây về Backend (/api/v1/cameras/:id/heartbeat).
    - ENTRY / EXIT: ALPR + Best-frame Voting + Cooldown 15s + Upload MinIO + Bắn Webhook cổng.
    - OVERVIEW: Giám sát đa giác ô đỗ (EMPTY / OCCUPIED / MISPARKED) + Chụp bằng chứng incidents/ + Bắn Webhook ô đỗ.
    """

    def __init__(
        self,
        config: CameraStreamConfig,
        settings: Settings,
        pipeline: AlprPipeline,
        voting_tracker: GateVotingTracker,
        storage: MinioEvidenceStorage,
        webhook_client: BackendWebhookClient,
        vehicle_detector: OnnxVehicleDetector | Any | None = None,
    ) -> None:
        self.config = config
        self.settings = settings
        self.pipeline = pipeline
        self.voting_tracker = voting_tracker
        self.storage = storage
        self.webhook_client = webhook_client
        self.vehicle_detector = vehicle_detector or OnnxVehicleDetector(
            model_path=settings.yolo_vehicle_onnx_model_path,
            conf_threshold=settings.yolo_conf_threshold,
            iou_threshold=settings.yolo_iou_threshold,
        )

        self._box_tracker = LightweightBoxTracker()
        self._slot_lock = threading.Lock()
        initial_slots = [
            SlotPolygon.from_dict(s) for s in (config.slots_polygons or [])
        ]
        self._slot_monitor = SlotStateMonitor(
            slots=initial_slots,
            occupied_threshold=settings.slot_occupied_ratio_threshold,
            misparked_threshold=settings.slot_misparked_iou_threshold,
            stability_sec=settings.slot_stability_sec,
            periodic_sync_sec=settings.slot_periodic_sync_sec,
        )

        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

        self.status: str = "OFFLINE"
        self.measured_fps: float = 0.0
        self.reconnect_count: int = 0
        self.last_error: str | None = None
        self._last_heartbeat_ts: float = 0.0

    @property
    def is_running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def update_slots_polygons(self, slots_raw: Sequence[dict[str, Any]]) -> int:
        parsed = [SlotPolygon.from_dict(s) for s in slots_raw]
        with self._slot_lock:
            self._slot_monitor.update_polygons(parsed)
        return len(parsed)

    def start(self) -> None:
        if self.is_running:
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run_loop,
            name=f"cam-worker-{self.config.camera_id[:8]}",
            daemon=True,
        )
        self._thread.start()

    def stop(self, timeout: float = 3.0) -> None:
        self._stop_event.set()
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=timeout)
        self.status = "OFFLINE"

    def snapshot_info(self) -> dict[str, Any]:
        with self._slot_lock:
            slot_count = len(self._slot_monitor.slots)
        return {
            "camera_id": self.config.camera_id,
            "camera_type": self.config.camera_type,
            "zone_id": self.config.zone_id,
            "rtsp_url": self.config.rtsp_url,
            "status": self.status,
            "fps": round(self.measured_fps, 2),
            "reconnect_count": self.reconnect_count,
            "configured_slots": slot_count,
            "last_error": self.last_error,
            "is_running": self.is_running,
        }

    def process_single_gate_frame(self, frame_bgr: Any, now_ts: float) -> list[VotedGateEvent]:
        """Xử lý 1 frame cổng ENTRY / EXIT."""
        raw_dets = self.pipeline.detector.detect(frame_bgr)
        tracked_dets = self._box_tracker.assign(raw_dets, now_ts)
        predictions = self.pipeline.process_frame(
            frame_bgr,
            hint_vehicle_type=self.config.hint_vehicle_type,
            detections_override=tracked_dets,
        )

        emitted: list[VotedGateEvent] = []
        for pred in predictions:
            ev = self.voting_tracker.observe(
                camera_id=self.config.camera_id,
                track_id=pred.track_id,
                timestamp=now_ts,
                plate=pred.plate,
                det_conf=pred.det_conf,
                panorama_frame=frame_bgr,
                crop_frame=pred.crop_image,
            )
            if ev is not None:
                emitted.append(ev)

        emitted.extend(self.voting_tracker.flush_ready(now_ts))

        for ev in emitted:
            self._dispatch_voted_event(ev)
        return emitted

    def process_single_overview_frame(
        self,
        frame_bgr: Any,
        now_ts: float,
        vehicles_override: Sequence[VehicleDetection] | None = None,
    ) -> SlotFrameDecision | None:
        """
        Xử lý 1 frame camera toàn cảnh OVERVIEW:
        - Phát hiện phương tiện -> Tính diện tích đè ô đa giác -> Lọc nhiễu ổn định thời gian.
        - Nếu phát hiện mới trạng thái MISPARKED -> Upload ảnh bằng chứng vào prefix incidents/.
        - Bắn webhook POST /api/v1/vision/slots-status về Backend.
        """
        vehicles = (
            list(vehicles_override)
            if vehicles_override is not None
            else self.vehicle_detector.detect(frame_bgr)
        )
        with self._slot_lock:
            if not self._slot_monitor.slots:
                return None
            decision = self._slot_monitor.evaluate_frame(vehicles=vehicles, now_ts=now_ts)

        if decision.should_dispatch and self.config.zone_id:
            self._dispatch_slots_decision(frame_bgr, decision)
        return decision

    def _dispatch_slots_decision(self, frame_bgr: Any, decision: SlotFrameDecision) -> None:
        if not self.config.zone_id:
            return
        try:
            snapshot_key: str | None = None
            if decision.has_new_misparked and frame_bgr is not None:
                cand_key = build_incident_snapshot_key(self.config.camera_id)
                jpeg_bytes = encode_resized_jpeg(
                    frame_bgr,
                    max_dim=self.settings.panorama_max_dim,
                    quality=self.settings.jpeg_quality,
                )
                snapshot_key = self.storage.put_jpeg(cand_key, jpeg_bytes)

            slots_payload = [item.to_webhook_dict() for item in decision.slots]
            self.webhook_client.send_slots_status(
                camera_id=self.config.camera_id,
                zone_id=self.config.zone_id,
                slots=slots_payload,
                snapshot_key=snapshot_key,
            )
        except Exception as exc:
            self.last_error = f"slots_dispatch_error: {exc}"
            logger.error("Failed to dispatch slots status for camera %s: %s", self.config.camera_id, exc)

    def _dispatch_voted_event(self, ev: VotedGateEvent) -> None:
        try:
            pano_key, crop_key = self.storage.upload_gate_evidence(
                stage=self.config.camera_type,
                event_id=ev.event_id,
                panorama_frame=ev.best_panorama_frame,
                crop_frame=ev.best_crop_frame,
            )
            self.webhook_client.send_gate_event(
                gate_stage=self.config.camera_type,
                voted_event=ev,
                panorama_key=pano_key,
                crop_key=crop_key,
            )
        except Exception as exc:
            self.last_error = f"dispatch_error: {exc}"
            logger.error("Failed to dispatch gate event %s: %s", ev.event_id, exc)

    def _maybe_send_heartbeat(self, now_ts: float, force: bool = False) -> None:
        if not force and (now_ts - self._last_heartbeat_ts) < self.settings.camera_heartbeat_interval_sec:
            return
        self._last_heartbeat_ts = now_ts
        try:
            self.webhook_client.send_heartbeat(
                camera_id=self.config.camera_id,
                status=self.status,
                fps=self.measured_fps,
                reconnect_count=self.reconnect_count,
                last_error=self.last_error,
            )
        except Exception as exc:
            logger.warning("Heartbeat delivery failed for camera %s: %s", self.config.camera_id, exc)

    def _run_loop(self) -> None:
        import cv2

        backoff_sec = 1.0
        min_frame_interval = 1.0 / max(1.0, self.config.target_fps)

        while not self._stop_event.is_set():
            cap = cv2.VideoCapture(self.config.rtsp_url)
            if not cap.isOpened():
                self.status = "OFFLINE"
                self.measured_fps = 0.0
                self.reconnect_count += 1
                self.last_error = f"Cannot open stream: {self.config.rtsp_url}"
                self._maybe_send_heartbeat(time.time(), force=True)
                self._stop_event.wait(backoff_sec)
                backoff_sec = min(backoff_sec * 2.0, 30.0)
                continue

            self.status = "ONLINE"
            self.last_error = None
            backoff_sec = 1.0
            frame_counter = 0
            window_start = time.time()
            self._maybe_send_heartbeat(window_start, force=True)

            try:
                while not self._stop_event.is_set():
                    t0 = time.time()
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        self.status = "OFFLINE"
                        self.measured_fps = 0.0
                        self.reconnect_count += 1
                        self.last_error = "Stream frame read failed (EOF or RTSP disconnect)"
                        self._maybe_send_heartbeat(time.time(), force=True)
                        break

                    frame_counter += 1
                    elapsed_win = t0 - window_start
                    if elapsed_win >= 2.0:
                        self.measured_fps = frame_counter / elapsed_win
                        frame_counter = 0
                        window_start = t0

                    if self.config.camera_type in {"ENTRY", "EXIT"}:
                        self.process_single_gate_frame(frame, t0)
                    elif self.config.camera_type == "OVERVIEW":
                        self.process_single_overview_frame(frame, t0)

                    self._maybe_send_heartbeat(t0)

                    proc_time = time.time() - t0
                    sleep_rem = min_frame_interval - proc_time
                    if sleep_rem > 0:
                        self._stop_event.wait(sleep_rem)
            finally:
                cap.release()

            if not self._stop_event.is_set():
                self._stop_event.wait(backoff_sec)
                backoff_sec = min(backoff_sec * 2.0, 30.0)


class StreamManager:
    """Quản lý tập trung toàn bộ worker camera đang hoạt động trong ai-service."""

    def __init__(
        self,
        settings: Settings,
        pipeline: AlprPipeline,
        voting_tracker: GateVotingTracker,
        storage: MinioEvidenceStorage,
        webhook_client: BackendWebhookClient,
        vehicle_detector: OnnxVehicleDetector | None = None,
    ) -> None:
        self.settings = settings
        self.pipeline = pipeline
        self.voting_tracker = voting_tracker
        self.storage = storage
        self.webhook_client = webhook_client
        self.vehicle_detector = vehicle_detector or OnnxVehicleDetector(
            model_path=settings.yolo_vehicle_onnx_model_path,
            conf_threshold=settings.yolo_conf_threshold,
            iou_threshold=settings.yolo_iou_threshold,
        )
        self._lock = threading.Lock()
        self._workers: dict[str, CameraStreamWorker] = {}

    def start_stream(self, config: CameraStreamConfig) -> dict[str, Any]:
        with self._lock:
            existing = self._workers.get(config.camera_id)
            if existing is not None:
                existing.stop()
            worker = CameraStreamWorker(
                config=config,
                settings=self.settings,
                pipeline=self.pipeline,
                voting_tracker=self.voting_tracker,
                storage=storage if (storage := self.storage) else self.storage,
                webhook_client=self.webhook_client,
                vehicle_detector=self.vehicle_detector,
            )
            self._workers[config.camera_id] = worker
            worker.start()
            return worker.snapshot_info()

    def update_camera_slots(self, camera_id: str, slots_raw: Sequence[dict[str, Any]]) -> int | None:
        with self._lock:
            worker = self._workers.get(camera_id)
        if worker is None:
            return None
        return worker.update_slots_polygons(slots_raw)

    def stop_stream(self, camera_id: str) -> bool:
        with self._lock:
            worker = self._workers.pop(camera_id, None)
        if worker is None:
            return False
        worker.stop()
        return True

    def stop_all(self) -> None:
        with self._lock:
            workers = list(self._workers.values())
            self._workers.clear()
        for w in workers:
            w.stop()

    def list_streams(self) -> list[dict[str, Any]]:
        with self._lock:
            return [w.snapshot_info() for w in self._workers.values()]
