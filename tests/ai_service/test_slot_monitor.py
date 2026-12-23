from __future__ import annotations

import json
import pathlib
import sys
import unittest
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parents[2]
AI_SERVICE_DIR = ROOT / "src" / "modules" / "ai-service"
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from app.alpr_pipeline import AlprPipeline  # noqa: E402
from app.config import Settings  # noqa: E402
from app.slot_monitor import (  # noqa: E402
    SlotPolygon,
    SlotStateMonitor,
    VehicleDetection,
    classify_slots_instant,
    compute_slot_box_overlap_ratio,
)
from app.storage import MinioEvidenceStorage, OBJECT_KEY_RE  # noqa: E402
from app.stream_worker import CameraStreamConfig, CameraStreamWorker  # noqa: E402
from app.voting_tracker import GateVotingTracker  # noqa: E402
from app.webhook_client import BackendWebhookClient  # noqa: E402


SAMPLE_SLOTS_RAW = [
    {"slot_code": "A-01", "polygon_coords": [[100, 120], [280, 120], [280, 340], [100, 340]]},
    {"slot_code": "A-02", "polygon_coords": [[290, 120], [470, 120], [470, 340], [290, 340]]},
    {"slot_code": "A-03", "polygon_coords": [[480, 120], [660, 120], [660, 340], [480, 340]]},
    {"slot_code": "A-04", "polygon_coords": [[670, 120], [850, 120], [850, 340], [670, 340]]},
]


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
        assert content_type == "image/jpeg"
        self.objects[(bucket_name, object_name)] = data.read(length)


class TestPolygonSlotGeometryAndClassification(unittest.TestCase):
    def test_exact_overlap_ratio_on_rectangular_and_angled_polygons(self) -> None:
        # Hình chữ nhật 100x100 (diện tích = 10,000), bbox đè đúng một nửa (50x100 = 5,000) -> 0.5
        rect_poly = [(0.0, 0.0), (100.0, 0.0), (100.0, 100.0), (0.0, 100.0)]
        self.assertAlmostEqual(
            compute_slot_box_overlap_ratio(rect_poly, (50.0, 0.0, 150.0, 100.0)),
            0.5,
            places=4,
        )

        # Đa giác hình bình hành nghiêng theo phối cảnh camera (đáy=100, cao=100 -> diện tích=10,000)
        angled_poly = [(20.0, 0.0), (120.0, 0.0), (100.0, 100.0), (0.0, 100.0)]
        # Hộp bao trọn toàn bộ đa giác -> tỷ lệ = 1.0
        self.assertAlmostEqual(
            compute_slot_box_overlap_ratio(angled_poly, (0.0, 0.0, 130.0, 110.0)),
            1.0,
            places=4,
        )
        # Không giao nhau -> 0.0
        self.assertEqual(
            compute_slot_box_overlap_ratio(angled_poly, (200.0, 200.0, 300.0, 300.0)),
            0.0,
        )

    def test_classify_empty_occupied_misparked_and_minor_graze(self) -> None:
        slots = [SlotPolygon.from_dict(s) for s in SAMPLE_SLOTS_RAW]

        # Xe 1: Đỗ gọn trong A-01 + hơi chạm nhẹ mép A-02 (< 5% < ngưỡng 15%) -> A-01 OCCUPIED, A-02 vẫn EMPTY!
        car_clean = VehicleDetection(bbox=(110, 130, 298, 330))
        # Xe 2: Đỗ đè vạch giữa A-03 và A-04 (mỗi bên bị chiếm > 40% >= 15%) -> cả A-03 & A-04 MISPARKED!
        car_straddle = VehicleDetection(bbox=(570, 130, 760, 330))

        items = {
            it.slot_code: it
            for it in classify_slots_instant(
                slots,
                [car_clean, car_straddle],
                occupied_threshold=0.30,
                misparked_threshold=0.15,
            )
        }

        self.assertEqual(items["A-01"].status, "OCCUPIED")
        self.assertGreater(items["A-01"].overlap_ratio, 0.70)

        self.assertEqual(items["A-02"].status, "EMPTY")
        self.assertLess(items["A-02"].overlap_ratio, 0.15)

        self.assertEqual(items["A-03"].status, "MISPARKED")
        self.assertEqual(items["A-03"].conflicting_slot_codes, ["A-03", "A-04"])
        self.assertEqual(items["A-04"].status, "MISPARKED")
        self.assertEqual(items["A-04"].conflicting_slot_codes, ["A-03", "A-04"])


class TestTemporalDebounceAndOverviewWorkerContract(unittest.TestCase):
    def test_passing_car_filtered_out_while_real_parking_updates_within_5s(self) -> None:
        slots = [SlotPolygon.from_dict(s) for s in SAMPLE_SLOTS_RAW]
        monitor = SlotStateMonitor(
            slots=slots,
            occupied_threshold=0.30,
            misparked_threshold=0.15,
            stability_sec=3.0,
            periodic_sync_sec=5.0,
        )

        # t=0.0: Đồng bộ lần đầu tiên -> toàn bộ EMPTY
        d0 = monitor.evaluate_frame([], now_ts=0.0)
        self.assertTrue(d0.should_dispatch)
        self.assertTrue(all(s.status == "EMPTY" for s in d0.slots))

        # t=1.0..2.2 (chỉ 1.2s < 3.0s): Xe chạy lướt ngang đè A-03 & A-04 rồi đi mất ở t=2.5
        transient_car = [VehicleDetection(bbox=(570, 130, 760, 330))]
        d1 = monitor.evaluate_frame(transient_car, now_ts=1.0)
        self.assertFalse(d1.status_changed)
        d2 = monitor.evaluate_frame(transient_car, now_ts=2.2)
        self.assertFalse(d2.status_changed)
        d3 = monitor.evaluate_frame([], now_ts=2.5)
        self.assertTrue(all(s.status == "EMPTY" for s in d3.slots))

        # t=10.0: Xe vào đỗ hẳn tại A-01 -> tới t=13.1 (3.1s <= 5.0s DoD) chuyển sang OCCUPIED!
        parked_car = [VehicleDetection(bbox=(115, 135, 270, 325))]
        monitor.evaluate_frame(parked_car, now_ts=10.0)
        d_parked = monitor.evaluate_frame(parked_car, now_ts=13.1)
        self.assertTrue(d_parked.status_changed)
        self.assertTrue(d_parked.should_dispatch)
        self.assertFalse(d_parked.has_new_misparked)
        by_code = {s.slot_code: s for s in d_parked.slots}
        self.assertEqual(by_code["A-01"].status, "OCCUPIED")

    def test_overview_worker_uploads_incident_snapshot_and_matches_webhook_schema(self) -> None:
        schema_path = ROOT / "src" / "contracts" / "api" / "webhooks.schema.json"
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        slots_schema = schema["$defs"]["SlotsStatusUpdateRequest"]
        slot_item_schema = slots_schema["properties"]["slots"]["items"]

        settings = Settings()
        fake_minio = _FakeMinioClient()
        dispatched: list[tuple[str, dict[str, Any], dict[str, str]]] = []

        def fake_transport(url: str, payload: dict[str, Any], headers: dict[str, str]) -> dict[str, Any]:
            dispatched.append((url, payload, headers))
            return {"success": True}

        worker = CameraStreamWorker(
            config=CameraStreamConfig(
                camera_id="30000000-0000-4000-8000-000000000003",
                camera_type="OVERVIEW",
                zone_id="20000000-0000-4000-8000-000000000001",
                rtsp_url="rtsp://media-mock:8554/zone-a-overview",
                slots_polygons=SAMPLE_SLOTS_RAW,
            ),
            settings=settings,
            pipeline=AlprPipeline(settings=settings),
            voting_tracker=GateVotingTracker(),
            storage=MinioEvidenceStorage(settings=settings, client=fake_minio),
            webhook_client=BackendWebhookClient(settings=settings, transport_fn=fake_transport),
        )

        # Lần 1 (t=0.0): Khởi tạo đồng bộ EMPTY (chưa có MISPARKED -> không upload ảnh incidents/)
        worker.process_single_overview_frame(b"fake_overview_jpeg", now_ts=0.0, vehicles_override=[])
        self.assertEqual(len(dispatched), 1)
        self.assertEqual(len(fake_minio.objects), 0)

        # Xe đỗ đè vạch A-03 & A-04 từ t=5.0 -> t=8.2 (ổn định 3.2s <= 5s)
        straddle_veh = [VehicleDetection(bbox=(570, 130, 760, 330))]
        worker.process_single_overview_frame(b"fake_overview_jpeg", now_ts=5.0, vehicles_override=straddle_veh)
        worker.process_single_overview_frame(b"fake_overview_jpeg", now_ts=8.2, vehicles_override=straddle_veh)

        # Phải tự upload 1 ảnh bằng chứng vào prefix incidents/ và bắn webhook có snapshot_key!
        self.assertEqual(len(fake_minio.objects), 1)
        uploaded_bucket, uploaded_key = next(iter(fake_minio.objects.keys()))
        self.assertEqual(uploaded_bucket, "alpr-evidence")
        self.assertTrue(uploaded_key.startswith("incidents/"))
        self.assertTrue(OBJECT_KEY_RE.match(uploaded_key))

        url, payload, headers = dispatched[-1]
        self.assertTrue(url.endswith("/api/v1/vision/slots-status"))
        self.assertIn("X-Internal-API-Key", headers)
        self.assertEqual(payload.get("snapshot_key"), uploaded_key)

        # Kiểm chứng 100% trường theo SlotsStatusUpdateRequest (additionalProperties: false)
        self.assertTrue(set(slots_schema["required"]).issubset(payload.keys()))
        self.assertTrue(set(payload.keys()).issubset(slots_schema["properties"].keys()))

        misparked_slots = [s for s in payload["slots"] if s["status"] == "MISPARKED"]
        self.assertEqual(len(misparked_slots), 2)
        for slot_entry in payload["slots"]:
            self.assertTrue(set(slot_item_schema["required"]).issubset(slot_entry.keys()))
            self.assertTrue(set(slot_entry.keys()).issubset(slot_item_schema["properties"].keys()))

        # Kiểm tra cập nhật nóng (hot-reload) đa giác ô đỗ
        updated_cnt = worker.update_slots_polygons(SAMPLE_SLOTS_RAW[:2])
        self.assertEqual(updated_cnt, 2)


if __name__ == "__main__":
    unittest.main()
