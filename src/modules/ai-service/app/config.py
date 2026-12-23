from __future__ import annotations

import os
from dataclasses import dataclass


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    """Cấu hình tập trung cho ai-service, đồng bộ 100% với src/core/.env.example."""

    port: int = int(os.getenv("PORT", os.getenv("AI_SERVICE_PORT", "8000")))
    internal_api_key: str = os.getenv(
        "INTERNAL_API_KEY", "alpr_internal_secret_key_change_me_2026"
    )
    backend_internal_url: str = os.getenv(
        "BACKEND_INTERNAL_URL", "http://backend:4000/api/v1"
    ).rstrip("/")

    # MinIO Object Storage (chỉ trả về object_key tương đối)
    minio_endpoint: str = os.getenv("MINIO_ENDPOINT", "minio:9000")
    minio_access_key: str = os.getenv(
        "MINIO_ACCESS_KEY", os.getenv("MINIO_ROOT_USER", "minio_admin")
    )
    minio_secret_key: str = os.getenv(
        "MINIO_SECRET_KEY", os.getenv("MINIO_ROOT_PASSWORD", "minio_secret_password")
    )
    minio_bucket: str = os.getenv("MINIO_BUCKET", "alpr-evidence")
    minio_secure: bool = _env_bool(
        "MINIO_SECURE", _env_bool("MINIO_USE_SSL", False)
    )

    # Mô hình YOLO ONNX & thông số tiền xử lý
    yolo_onnx_model_path: str = os.getenv(
        "YOLO_ONNX_MODEL_PATH", "weights/best.onnx"
    )
    yolo_conf_threshold: float = float(os.getenv("YOLO_CONF_THRESHOLD", "0.35"))
    yolo_iou_threshold: float = float(os.getenv("YOLO_IOU_THRESHOLD", "0.45"))
    panorama_max_dim: int = int(os.getenv("PANORAMA_MAX_DIM", "1280"))
    jpeg_quality: int = int(os.getenv("JPEG_QUALITY", "80"))

    # Best-frame Majority Voting & Cooldown 15s (ADR-004)
    alpr_vote_window_sec: float = float(os.getenv("ALPR_VOTE_WINDOW_SEC", "1.2"))
    alpr_vote_min_frames: int = int(os.getenv("ALPR_VOTE_MIN_FRAMES", "5"))
    alpr_cooldown_sec: float = float(os.getenv("ALPR_COOLDOWN_SEC", "15.0"))

    # Slot monitoring & RTSP Heartbeat (ADR-005)
    yolo_vehicle_onnx_model_path: str = os.getenv(
        "YOLO_VEHICLE_ONNX_MODEL_PATH", "weights/yolo11n_vehicle.onnx"
    )
    slot_occupied_ratio_threshold: float = float(
        os.getenv("SLOT_OCCUPIED_RATIO_THRESHOLD", "0.30")
    )
    slot_misparked_iou_threshold: float = float(
        os.getenv("SLOT_MISPARKED_IOU_THRESHOLD", "0.15")
    )
    slot_stability_sec: float = float(os.getenv("SLOT_STABILITY_SEC", "3.0"))
    slot_periodic_sync_sec: float = float(os.getenv("SLOT_PERIODIC_SYNC_SEC", "5.0"))
    camera_heartbeat_interval_sec: float = float(
        os.getenv("CAMERA_HEARTBEAT_INTERVAL_SEC", "30.0")
    )


def load_settings() -> Settings:
    return Settings()
