from __future__ import annotations

import datetime as dt
import json
import logging
import time
import urllib.error
import urllib.request
from typing import Any, Callable

from .config import Settings
from .storage import OBJECT_KEY_RE
from .vn_plate import CONTRACT_NORMALIZED_RE
from .voting_tracker import VotedGateEvent

logger = logging.getLogger(__name__)


def _iso_utc(ts: float | dt.datetime | None = None) -> str:
    if ts is None:
        d = dt.datetime.now(dt.timezone.utc)
    elif isinstance(ts, (int, float)):
        d = dt.datetime.fromtimestamp(float(ts), tz=dt.timezone.utc)
    else:
        d = ts.astimezone(dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def build_gate_event_payload(
    voted_event: VotedGateEvent,
    panorama_key: str,
    crop_key: str,
) -> dict[str, Any]:
    """
    Đóng gói payload khớp 100% với $defs.AlprGateEventRequest (additionalProperties: false)
    trong src/contracts/api/webhooks.schema.json.
    """
    if not OBJECT_KEY_RE.match(panorama_key) or not OBJECT_KEY_RE.match(crop_key):
        raise ValueError("panorama_key and crop_key must be valid relative MinIO object_keys")
    if not CONTRACT_NORMALIZED_RE.match(voted_event.plate.plate_normalized):
        raise ValueError(f"Invalid plate_normalized: {voted_event.plate.plate_normalized}")

    return {
        "event_id": voted_event.event_id,
        "camera_id": voted_event.camera_id,
        "track_id": int(max(1, voted_event.track_id)),
        "captured_at": _iso_utc(voted_event.captured_at_ts),
        "vehicle_type": voted_event.plate.vehicle_type,
        "plate_raw": voted_event.plate.plate_raw,
        "plate_display": voted_event.plate.plate_display,
        "plate_normalized": voted_event.plate.plate_normalized,
        "plate_layout": voted_event.plate.plate_layout,
        "ocr_conf": float(voted_event.plate.ocr_conf),
        "det_conf": float(voted_event.det_conf),
        "voted_frames": int(max(1, voted_event.voted_frames)),
        "panorama_key": panorama_key,
        "crop_key": crop_key,
        "top_candidates": voted_event.top_candidates[:3],
    }


def build_heartbeat_payload(
    status: str,
    fps: float,
    reconnect_count: int = 0,
    last_error: str | None = None,
    reported_at: float | dt.datetime | None = None,
) -> dict[str, Any]:
    """Khớp 100% với $defs.CameraHeartbeatRequest trong webhooks.schema.json."""
    if status not in {"ONLINE", "OFFLINE"}:
        raise ValueError(f"Invalid heartbeat status: {status}")
    return {
        "status": status,
        "fps": round(max(0.0, float(fps)), 2),
        "reconnect_count": int(max(0, reconnect_count)),
        "last_error": last_error,
        "reported_at": _iso_utc(reported_at),
    }


def build_slots_status_payload(
    camera_id: str,
    zone_id: str,
    slots: list[dict[str, Any]],
    captured_at: float | dt.datetime | None = None,
    snapshot_key: str | None = None,
) -> dict[str, Any]:
    """Khớp 100% với $defs.SlotsStatusUpdateRequest (sẵn sàng cho cả TASK-03)."""
    payload: dict[str, Any] = {
        "camera_id": camera_id,
        "zone_id": zone_id,
        "captured_at": _iso_utc(captured_at),
        "slots": slots,
    }
    if snapshot_key is not None:
        if not OBJECT_KEY_RE.match(snapshot_key):
            raise ValueError(f"Invalid snapshot_key: {snapshot_key}")
        payload["snapshot_key"] = snapshot_key
    return payload


class BackendWebhookClient:
    """
    Client gọi các webhook nội bộ của Backend (/alpr/entry, /alpr/exit, /vision/slots-status, /cameras/:id/heartbeat).
    Luôn đính kèm header bắt buộc X-Internal-API-Key.
    """

    def __init__(
        self,
        settings: Settings,
        transport_fn: Callable[[str, dict[str, Any], dict[str, str]], dict[str, Any]] | None = None,
        timeout_sec: float = 5.0,
        max_retries: int = 2,
    ) -> None:
        self.settings = settings
        self.timeout_sec = timeout_sec
        self.max_retries = max_retries
        self._transport_fn = transport_fn

    def _headers(self) -> dict[str, str]:
        if len(self.settings.internal_api_key) < 16:
            raise ValueError("INTERNAL_API_KEY must be at least 16 characters per contract")
        return {
            "Content-Type": "application/json",
            "X-Internal-API-Key": self.settings.internal_api_key,
        }

    def _post(self, relative_path: str, payload: dict[str, Any]) -> dict[str, Any]:
        url = f"{self.settings.backend_internal_url}/{relative_path.lstrip('/')}"
        headers = self._headers()

        if self._transport_fn is not None:
            return self._transport_fn(url, payload, headers)

        body = json.dumps(payload).encode("utf-8")
        last_exc: Exception | None = None

        for attempt in range(self.max_retries + 1):
            req = urllib.request.Request(url=url, data=body, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                    raw = resp.read().decode("utf-8")
                    return json.loads(raw) if raw else {"success": True}
            except urllib.error.HTTPError as exc:
                # Lỗi 4xx không retry (sai schema hoặc sai API key)
                if 400 <= exc.code < 500:
                    err_body = exc.read().decode("utf-8", errors="replace")
                    logger.error("Webhook 4xx rejected (%s %s): %s", exc.code, url, err_body)
                    raise
                last_exc = exc
            except Exception as exc:
                last_exc = exc

            if attempt < self.max_retries:
                time.sleep(0.3 * (2**attempt))

        logger.error("Webhook failed after retries (%s): %s", url, last_exc)
        raise RuntimeError(f"Webhook POST failed for {url}: {last_exc}") from last_exc

    def send_gate_event(
        self,
        gate_stage: str,
        voted_event: VotedGateEvent,
        panorama_key: str,
        crop_key: str,
    ) -> dict[str, Any]:
        endpoint = "/alpr/exit" if gate_stage.upper() == "EXIT" else "/alpr/entry"
        payload = build_gate_event_payload(voted_event, panorama_key, crop_key)
        return self._post(endpoint, payload)

    def send_heartbeat(
        self,
        camera_id: str,
        status: str,
        fps: float,
        reconnect_count: int = 0,
        last_error: str | None = None,
    ) -> dict[str, Any]:
        payload = build_heartbeat_payload(
            status=status,
            fps=fps,
            reconnect_count=reconnect_count,
            last_error=last_error,
        )
        return self._post(f"/cameras/{camera_id}/heartbeat", payload)

    def send_slots_status(
        self,
        camera_id: str,
        zone_id: str,
        slots: list[dict[str, Any]],
        snapshot_key: str | None = None,
    ) -> dict[str, Any]:
        payload = build_slots_status_payload(
            camera_id=camera_id,
            zone_id=zone_id,
            slots=slots,
            snapshot_key=snapshot_key,
        )
        return self._post("/vision/slots-status", payload)
