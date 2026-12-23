from __future__ import annotations

import json
import pathlib
import re
import sys
import unittest
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parents[2]
AI_SERVICE_DIR = ROOT / "src" / "modules" / "ai-service"
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from app.alpr_pipeline import AlprPipeline, PlateDetection  # noqa: E402
from app.config import Settings  # noqa: E402
from app.storage import MinioEvidenceStorage, OBJECT_KEY_RE, build_session_object_keys  # noqa: E402
from app.stream_worker import CameraStreamConfig, CameraStreamWorker  # noqa: E402
from app.vn_plate import OcrTextBox, assemble_ocr_boxes, normalize_vn_plate  # noqa: E402
from app.voting_tracker import GateVotingTracker  # noqa: E402
from app.webhook_client import BackendWebhookClient, build_heartbeat_payload  # noqa: E402


class _FakeDetector:
    def __init__(self, bbox: tuple[int, int, int, int] = (200, 300, 420, 380)) -> None:
        self.bbox = bbox
        self.is_ready = True

    def detect(self, _frame: Any) -> list[PlateDetection]:
        return [PlateDetection(bbox=self.bbox, confidence=0.94, track_id=1)]


class _FakeMinioClient:
    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], bytes] = {}

    def put_object(
        self,
        bucket_name: str,
        object_name: str,
        data: Any,
        length: int,
        content_type: str,
    ) -> None:
        raw = data.read(length)
        assert content_type == "image/jpeg"
        self.objects[(bucket_name, object_name)] = raw


class TestVietnamesePlateNormalization(unittest.TestCase):
    def test_car_1_line_5_digits_and_4_digits(self) -> None:
        p5 = normalize_vn_plate("30A-123.45", plate_layout="1_LINE", ocr_conf=0.96)
        self.assertIsNotNone(p5)
        assert p5 is not None
        self.assertEqual(p5.plate_normalized, "30A12345")
        self.assertEqual(p5.plate_display, "30A-123.45")
        self.assertEqual(p5.vehicle_type, "CAR")
        self.assertEqual(p5.plate_layout, "1_LINE")

        p4 = normalize_vn_plate("51F 9876", plate_layout="1_LINE", ocr_conf=0.91)
        self.assertIsNotNone(p4)
        assert p4 is not None
        self.assertEqual(p4.plate_normalized, "51F9876")
        self.assertEqual(p4.plate_display, "51F-9876")
        self.assertEqual(p4.vehicle_type, "CAR")

    def test_car_special_2_letter_series(self) -> None:
        pld = normalize_vn_plate("29LD-123.45")
        self.assertIsNotNone(pld)
        assert pld is not None
        self.assertEqual(pld.plate_normalized, "29LD12345")
        self.assertEqual(pld.plate_display, "29LD-123.45")
        self.assertEqual(pld.vehicle_type, "CAR")

    def test_motorbike_2_line_box_assembly_and_electric_md(self) -> None:
        boxes = [
            OcrTextBox(text="678.90", confidence=0.95, box=[[10, 80], [150, 80], [150, 120], [10, 120]]),
            OcrTextBox(text="29-B1", confidence=0.91, box=[[20, 10], [140, 10], [140, 50], [20, 50]]),
        ]
        raw_txt, layout, conf = assemble_ocr_boxes(boxes)
        self.assertEqual(layout, "2_LINE")
        self.assertEqual(raw_txt, "29-B1 678.90")

        pm = normalize_vn_plate(raw_txt, plate_layout=layout, ocr_conf=conf)
        self.assertIsNotNone(pm)
        assert pm is not None
        self.assertEqual(pm.plate_normalized, "29B167890")
        self.assertEqual(pm.plate_display, "29-B1 678.90")
        self.assertEqual(pm.vehicle_type, "MOTORBIKE")
        self.assertEqual(pm.plate_layout, "2_LINE")

        pmd = normalize_vn_plate("29-MĐ1\n123.45")
        self.assertIsNotNone(pmd)
        assert pmd is not None
        self.assertEqual(pmd.plate_normalized, "29MD112345")
        self.assertEqual(pmd.plate_display, "29-MD1 123.45")
        self.assertEqual(pmd.vehicle_type, "MOTORBIKE")
        self.assertEqual(pmd.plate_layout, "2_LINE")

    def test_ocr_misread_character_correction(self) -> None:
        # 'O' -> '0', 'I' -> '1', 'S' -> '5', và ký tự seri thứ 3 bị đọc nhầm '8' -> 'B'
        fixed = normalize_vn_plate("3O8-I23.4S", ocr_conf=0.84)
        self.assertIsNotNone(fixed)
        assert fixed is not None
        self.assertEqual(fixed.plate_normalized, "30B12345")
        self.assertEqual(fixed.plate_display, "30B-123.45")

        self.assertIsNone(normalize_vn_plate("HELLO-WORLD"))


class TestBestFrameVotingAndCooldown(unittest.TestCase):
    def test_weighted_majority_voting_and_15s_cooldown(self) -> None:
        tracker = GateVotingTracker(vote_window_sec=1.2, vote_min_frames=5, cooldown_sec=15.0)
        cam_id = "30000000-0000-4000-8000-000000000001"

        samples = [
            (10.00, "30A-123.48", 0.55, b"pano_1", b"crop_1"),
            (10.15, "30A-123.45", 0.81, b"pano_2", b"crop_2"),
            (10.30, "30A-123.45", 0.98, b"sharpest_pano_3", b"sharpest_crop_3"),
            (10.45, "30A-123.45", 0.88, b"pano_4", b"crop_4"),
            (10.60, "30A-123.46", 0.51, b"pano_5", b"crop_5"),
        ]

        emitted = None
        for idx, (ts, text, conf, pano, crop) in enumerate(samples, start=1):
            plate = normalize_vn_plate(text, ocr_conf=conf)
            assert plate is not None
            ev = tracker.observe(
                camera_id=cam_id,
                track_id=12,
                timestamp=ts,
                plate=plate,
                det_conf=0.92,
                panorama_frame=pano,
                crop_frame=crop,
            )
            if idx < 5:
                self.assertIsNone(ev)
            else:
                emitted = ev

        self.assertIsNotNone(emitted)
        assert emitted is not None
        self.assertEqual(emitted.plate.plate_normalized, "30A12345")
        self.assertEqual(emitted.plate.ocr_conf, 0.98)
        self.assertEqual(emitted.best_panorama_frame, b"sharpest_pano_3")
        self.assertEqual(emitted.best_crop_frame, b"sharpest_crop_3")
        self.assertEqual(emitted.voted_frames, 5)
        self.assertEqual(len(emitted.top_candidates), 3)
        self.assertEqual(emitted.top_candidates[0]["plate_normalized"], "30A12345")

        # Cùng xe bò chậm tại cổng bị đổi track_id sau 6 giây (< 15s cooldown) -> Phải bị chặn!
        dup_plate = normalize_vn_plate("30A-123.45", ocr_conf=0.95)
        assert dup_plate is not None
        for i in range(5):
            dup_ev = tracker.observe(
                camera_id=cam_id,
                track_id=99,
                timestamp=16.0 + i * 0.1,
                plate=dup_plate,
                det_conf=0.9,
                panorama_frame=b"dup",
                crop_frame=b"dup",
            )
            self.assertIsNone(dup_ev)

        # Sau 16 giây kể từ lúc chốt (ts > 10.60 + 15.0 = 25.60) -> Xe quay lại được phép tạo sự kiện mới
        for i in range(5):
            later_ev = tracker.observe(
                camera_id=cam_id,
                track_id=105,
                timestamp=27.0 + i * 0.1,
                plate=dup_plate,
                det_conf=0.93,
                panorama_frame=b"new_pano",
                crop_frame=b"new_crop",
            )
        self.assertIsNotNone(later_ev)

    def test_fast_vehicle_flush_after_window(self) -> None:
        tracker = GateVotingTracker(vote_window_sec=1.2, vote_min_frames=5, cooldown_sec=15.0)
        cam_id = "30000000-0000-4000-8000-000000000002"
        plate = normalize_vn_plate("30A-888.88", ocr_conf=0.94)
        assert plate is not None

        self.assertIsNone(tracker.observe(cam_id, 1, 100.0, plate, 0.9, b"p1", b"c1"))
        self.assertIsNone(tracker.observe(cam_id, 1, 100.2, plate, 0.95, b"p2", b"c2"))

        flushed = tracker.flush_ready(101.3)
        self.assertEqual(len(flushed), 1)
        self.assertEqual(flushed[0].plate.plate_normalized, "30A88888")
        self.assertEqual(flushed[0].voted_frames, 2)


class TestGateWorkerAndContractCompliance(unittest.TestCase):
    def test_end_to_end_worker_matches_webhooks_json_schema(self) -> None:
        schema_path = ROOT / "src" / "contracts" / "api" / "webhooks.schema.json"
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        gate_schema = schema["$defs"]["AlprGateEventRequest"]
        hb_schema = schema["$defs"]["CameraHeartbeatRequest"]

        settings = Settings()
        fake_minio = _FakeMinioClient()
        dispatched_requests: list[tuple[str, dict[str, Any], dict[str, str]]] = []

        def fake_transport(url: str, payload: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
            dispatched_requests.append((url, payload, headers))
            return {"success": True}

        pipeline = AlprPipeline(
            settings=settings,
            detector=_FakeDetector(),
            ocr_fn=lambda _crop: [
                OcrTextBox(
                    text="30A-888.88",
                    confidence=0.96,
                    box=[[0, 0], [180, 0], [180, 45], [0, 45]],
                )
            ],
        )
        voting = GateVotingTracker(vote_window_sec=1.2, vote_min_frames=5, cooldown_sec=15.0)
        storage = MinioEvidenceStorage(settings=settings, client=fake_minio)
        webhook_client = BackendWebhookClient(settings=settings, transport_fn=fake_transport)

        worker = CameraStreamWorker(
            config=CameraStreamConfig(
                camera_id="30000000-0000-4000-8000-000000000001",
                camera_type="ENTRY",
                rtsp_url="rtsp://media-mock:8554/gate-entry",
            ),
            settings=settings,
            pipeline=pipeline,
            voting_tracker=voting,
            storage=storage,
            webhook_client=webhook_client,
        )

        for i in range(5):
            worker.process_single_gate_frame(b"fake_jpeg_frame_bytes", now_ts=500.0 + i * 0.1)

        self.assertEqual(len(fake_minio.objects), 2)
        self.assertEqual(len(dispatched_requests), 1)

        url, payload, headers = dispatched_requests[0]
        self.assertTrue(url.endswith("/api/v1/alpr/entry"))
        self.assertIn("X-Internal-API-Key", headers)
        self.assertGreaterEqual(len(headers["X-Internal-API-Key"]), 16)

        # Kiểm tra khớp 100% trường bắt buộc và additionalProperties: false của webhooks.schema.json
        required_fields = set(gate_schema["required"])
        allowed_fields = set(gate_schema["properties"].keys())
        self.assertTrue(required_fields.issubset(payload.keys()))
        self.assertTrue(set(payload.keys()).issubset(allowed_fields))

        self.assertTrue(OBJECT_KEY_RE.match(payload["panorama_key"]))
        self.assertTrue(OBJECT_KEY_RE.match(payload["crop_key"]))
        self.assertNotIn("minio:9000", payload["panorama_key"])
        self.assertTrue(
            re.match(gate_schema["properties"]["plate_normalized"]["pattern"], payload["plate_normalized"])
        )

        # Kiểm tra schema Heartbeat
        hb_payload = build_heartbeat_payload(status="ONLINE", fps=24.8, reconnect_count=0)
        self.assertTrue(set(hb_schema["required"]).issubset(hb_payload.keys()))
        self.assertTrue(set(hb_payload.keys()).issubset(hb_schema["properties"].keys()))

        pano_k, crop_k = build_session_object_keys("EXIT", "123e4567-e89b-12d3-a456-426614174000")
        self.assertTrue(pano_k.startswith("sessions/"))
        self.assertTrue(crop_k.startswith("sessions/"))


if __name__ == "__main__":
    unittest.main()
