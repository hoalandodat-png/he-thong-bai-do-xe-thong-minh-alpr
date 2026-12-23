from __future__ import annotations

import datetime as dt
import io
import logging
import re
from typing import Any

from .config import Settings

logger = logging.getLogger(__name__)

# Khớp tuyệt đối $defs.ObjectKey trong src/contracts/api/webhooks.schema.json
OBJECT_KEY_RE = re.compile(r"^(sessions|incidents|feedback)/[A-Za-z0-9._/-]+\.(jpg|jpeg|png)$")


def build_session_object_keys(
    stage: str,
    event_id: str,
    captured_at: dt.datetime | None = None,
) -> tuple[str, str]:
    """
    Sinh cặp (panorama_key, crop_key) tương đối trong prefix sessions/YYYY-MM-DD/.
    Tuyệt đối không trả về URL http://minio:9000/... (ADR-006).
    """
    ts = (captured_at or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    date_folder = ts.strftime("%Y-%m-%d")
    safe_stage = "exit" if stage.upper() == "EXIT" else "entry"
    safe_id = re.sub(r"[^A-Za-z0-9_-]", "", event_id)

    panorama_key = f"sessions/{date_folder}/{safe_stage}_{safe_id}_panorama.jpg"
    crop_key = f"sessions/{date_folder}/{safe_stage}_{safe_id}_crop.jpg"

    if not OBJECT_KEY_RE.match(panorama_key) or not OBJECT_KEY_RE.match(crop_key):
        raise ValueError(f"Generated invalid MinIO object_key: {panorama_key}, {crop_key}")
    return panorama_key, crop_key


def build_incident_snapshot_key(
    camera_id: str,
    captured_at: dt.datetime | None = None,
) -> str:
    """Sinh object_key trong prefix incidents/ (không bị xóa bởi MinIO Lifecycle 45 ngày)."""
    ts = (captured_at or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    date_folder = ts.strftime("%Y-%m-%d")
    stamp = ts.strftime("%H%M%S_%f")
    safe_cam = re.sub(r"[^A-Za-z0-9_-]", "", camera_id)
    key = f"incidents/{date_folder}/cam_{safe_cam}_{stamp}.jpg"
    if not OBJECT_KEY_RE.match(key):
        raise ValueError(f"Generated invalid incident object_key: {key}")
    return key


def encode_resized_jpeg(image_bgr: Any, max_dim: int = 1280, quality: int = 80) -> bytes:
    """
    Resize ảnh sao cho cạnh dài nhất <= max_dim (1280px) giữ nguyên tỷ lệ và nén JPEG quality=80.
    Hỗ trợ truyền trực tiếp bytes/bytearray khi chạy unit test không cần OpenCV.
    """
    if isinstance(image_bgr, (bytes, bytearray)):
        return bytes(image_bgr)

    import cv2

    img = image_bgr
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest > max_dim and longest > 0:
        scale = float(max_dim) / float(longest)
        new_w = max(1, int(round(w * scale)))
        new_h = max(1, int(round(h * scale)))
        img = cv2.resize(img, (new_w, new_h), interpolation=cv2.INTER_AREA)

    clamped_q = max(10, min(int(quality), 100))
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), clamped_q])
    if not ok:
        raise RuntimeError("OpenCV failed to encode image to JPEG")
    return buf.tobytes()


class MinioEvidenceStorage:
    """Quản lý nén JPEG và upload ảnh bằng chứng lên bucket alpr-evidence."""

    def __init__(self, settings: Settings, client: Any | None = None) -> None:
        self.settings = settings
        self._client = client

    def _get_client(self) -> Any:
        if self._client is None:
            from minio import Minio

            self._client = Minio(
                self.settings.minio_endpoint,
                access_key=self.settings.minio_access_key,
                secret_key=self.settings.minio_secret_key,
                secure=self.settings.minio_secure,
            )
        return self._client

    def put_jpeg(self, object_key: str, jpeg_bytes: bytes) -> str:
        if not OBJECT_KEY_RE.match(object_key):
            raise ValueError(f"Refusing to upload invalid object_key: {object_key}")
        client = self._get_client()
        stream = io.BytesIO(jpeg_bytes)
        client.put_object(
            bucket_name=self.settings.minio_bucket,
            object_name=object_key,
            data=stream,
            length=len(jpeg_bytes),
            content_type="image/jpeg",
        )
        return object_key

    def upload_gate_evidence(
        self,
        stage: str,
        event_id: str,
        panorama_frame: Any,
        crop_frame: Any,
        captured_at: dt.datetime | None = None,
    ) -> tuple[str, str]:
        panorama_key, crop_key = build_session_object_keys(stage, event_id, captured_at)
        pano_bytes = encode_resized_jpeg(
            panorama_frame,
            max_dim=self.settings.panorama_max_dim,
            quality=self.settings.jpeg_quality,
        )
        crop_bytes = encode_resized_jpeg(
            crop_frame,
            max_dim=640,
            quality=max(85, self.settings.jpeg_quality),
        )
        self.put_jpeg(panorama_key, pano_bytes)
        self.put_jpeg(crop_key, crop_bytes)
        return panorama_key, crop_key
