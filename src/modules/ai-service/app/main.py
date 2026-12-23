from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .alpr_pipeline import AlprPipeline
from .config import Settings, load_settings
from .slot_monitor import (
    OnnxVehicleDetector,
    SlotPolygon,
    VehicleDetection,
    classify_slots_instant,
)
from .storage import MinioEvidenceStorage
from .stream_worker import CameraStreamConfig, StreamManager
from .voting_tracker import GateVotingTracker
from .webhook_client import BackendWebhookClient


class SlotPolygonPayload(BaseModel):
    slot_code: str = Field(..., min_length=2, max_length=20)
    polygon_coords: list[list[float]] = Field(..., min_length=3)


class VehicleBoxPayload(BaseModel):
    bbox: tuple[float, float, float, float]
    confidence: float = Field(default=0.9, ge=0.0, le=1.0)
    class_id: int = 2


class StreamStartRequest(BaseModel):
    camera_id: str = Field(..., description="UUID của camera trong bảng cameras")
    camera_type: Literal["ENTRY", "EXIT", "OVERVIEW"]
    rtsp_url: str = Field(..., min_length=3, description="Đường dẫn RTSP hoặc file video mẫu")
    zone_id: str | None = None
    hint_vehicle_type: Literal["CAR", "MOTORBIKE"] | None = None
    target_fps: float = Field(default=10.0, ge=1.0, le=30.0)
    slots: list[SlotPolygonPayload] | None = Field(
        default=None,
        description="Danh sách đa giác ô đỗ (bắt buộc khi camera_type = OVERVIEW để giám sát vị trí đỗ)",
    )


class StreamSlotsUpdateRequest(BaseModel):
    slots: list[SlotPolygonPayload] = Field(..., min_length=1)


class SlotsCalibrateRequest(BaseModel):
    slots: list[SlotPolygonPayload] = Field(..., min_length=1)
    vehicles: list[VehicleBoxPayload] = Field(default_factory=list)


class StreamStopRequest(BaseModel):
    camera_id: str = Field(..., description="UUID của camera cần dừng")


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    pipeline = AlprPipeline(settings=cfg)
    vehicle_detector = OnnxVehicleDetector(
        model_path=cfg.yolo_vehicle_onnx_model_path,
        conf_threshold=cfg.yolo_conf_threshold,
        iou_threshold=cfg.yolo_iou_threshold,
    )
    voting_tracker = GateVotingTracker(
        vote_window_sec=cfg.alpr_vote_window_sec,
        vote_min_frames=cfg.alpr_vote_min_frames,
        cooldown_sec=cfg.alpr_cooldown_sec,
    )
    storage = MinioEvidenceStorage(settings=cfg)
    webhook_client = BackendWebhookClient(settings=cfg)
    stream_manager = StreamManager(
        settings=cfg,
        pipeline=pipeline,
        voting_tracker=voting_tracker,
        storage=storage,
        webhook_client=webhook_client,
        vehicle_detector=vehicle_detector,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        stream_manager.stop_all()

    app = FastAPI(
        title="Smart Parking AI Service (ALPR & Slot Vision)",
        version="1.1.0",
        lifespan=lifespan,
    )

    app.state.settings = cfg
    app.state.pipeline = pipeline
    app.state.vehicle_detector = vehicle_detector
    app.state.stream_manager = stream_manager

    @app.get("/health")
    def health() -> dict:
        return {
            "success": True,
            "data": {
                "service": "ai-service",
                "onnx_plate_model_path": cfg.yolo_onnx_model_path,
                "onnx_plate_model_loaded": pipeline.detector.is_ready,
                "onnx_vehicle_model_path": cfg.yolo_vehicle_onnx_model_path,
                "onnx_vehicle_model_loaded": vehicle_detector.is_ready,
                "minio_bucket": cfg.minio_bucket,
                "vote_window_sec": cfg.alpr_vote_window_sec,
                "cooldown_sec": cfg.alpr_cooldown_sec,
                "slot_misparked_threshold": cfg.slot_misparked_iou_threshold,
                "slot_stability_sec": cfg.slot_stability_sec,
                "active_streams": stream_manager.list_streams(),
            },
        }

    @app.post("/predict/image")
    async def predict_image(
        image: UploadFile = File(..., description="Ảnh chụp biển số hoặc toàn cảnh xe"),
        hint_vehicle_type: Literal["CAR", "MOTORBIKE"] | None = Form(default=None),
    ) -> dict:
        raw_bytes = await image.read()
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="Uploaded image is empty")

        try:
            import cv2
            import numpy as np

            arr = np.frombuffer(raw_bytes, dtype=np.uint8)
            frame_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to decode image: {exc}") from exc

        if frame_bgr is None:
            raise HTTPException(status_code=400, detail="Invalid image format")

        preds = pipeline.process_frame(frame_bgr, hint_vehicle_type=hint_vehicle_type)
        return {
            "success": True,
            "data": {
                "count": len(preds),
                "detections": [
                    {
                        "plate_raw": p.plate.plate_raw,
                        "plate_display": p.plate.plate_display,
                        "plate_normalized": p.plate.plate_normalized,
                        "plate_layout": p.plate.plate_layout,
                        "vehicle_type": p.plate.vehicle_type,
                        "ocr_conf": p.plate.ocr_conf,
                        "det_conf": p.det_conf,
                        "bbox": list(p.bbox),
                    }
                    for p in preds
                ],
            },
        }

    @app.post("/slots/calibrate")
    def calibrate_slots(req: SlotsCalibrateRequest) -> dict:
        """
        Kiểm tra nhanh cấu hình đa giác ô đỗ và phân loại tức thời EMPTY / OCCUPIED / MISPARKED
        trước khi lưu chính thức vào bảng parking_slots.
        """
        try:
            slots = [SlotPolygon.from_dict(s.model_dump()) for s in req.slots]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        vehicles = [
            VehicleDetection(bbox=v.bbox, confidence=v.confidence, class_id=v.class_id)
            for v in req.vehicles
        ]
        evaluated = classify_slots_instant(
            slots=slots,
            vehicles=vehicles,
            occupied_threshold=cfg.slot_occupied_ratio_threshold,
            misparked_threshold=cfg.slot_misparked_iou_threshold,
        )
        return {
            "success": True,
            "data": {
                "slots": [item.to_webhook_dict() for item in evaluated],
            },
        }

    @app.post("/stream/start")
    def stream_start(req: StreamStartRequest) -> dict:
        if req.camera_type == "OVERVIEW" and not req.zone_id:
            raise HTTPException(status_code=400, detail="zone_id is required for OVERVIEW camera stream")
        slots_raw = [s.model_dump() for s in req.slots] if req.slots else None
        info = stream_manager.start_stream(
            CameraStreamConfig(
                camera_id=req.camera_id,
                camera_type=req.camera_type,
                rtsp_url=req.rtsp_url,
                zone_id=req.zone_id,
                hint_vehicle_type=req.hint_vehicle_type,
                target_fps=req.target_fps,
                slots_polygons=slots_raw,
            )
        )
        return {"success": True, "data": info}

    @app.put("/stream/{camera_id}/slots")
    def stream_update_slots(camera_id: str, req: StreamSlotsUpdateRequest) -> dict:
        updated = stream_manager.update_camera_slots(
            camera_id=camera_id,
            slots_raw=[s.model_dump() for s in req.slots],
        )
        if updated is None:
            raise HTTPException(status_code=404, detail=f"Active stream not found for camera {camera_id}")
        return {"success": True, "data": {"camera_id": camera_id, "updated_slots": updated}}

    @app.post("/stream/stop")
    def stream_stop(req: StreamStopRequest) -> dict:
        stopped = stream_manager.stop_stream(req.camera_id)
        return {"success": True, "data": {"camera_id": req.camera_id, "stopped": stopped}}

    return app


app = create_app()
