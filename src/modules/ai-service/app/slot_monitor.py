from __future__ import annotations

import logging
import pathlib
from dataclasses import dataclass, field
from typing import Any, Sequence

logger = logging.getLogger(__name__)

# Các class_id phương tiện chuẩn của tập COCO (car=2, motorcycle=3, bus=5, truck=7)
COCO_VEHICLE_CLASS_IDS = {2, 3, 5, 7}


@dataclass(frozen=True)
class SlotPolygon:
    """Định nghĩa 1 ô đỗ xe theo đa giác từ bảng parking_slots."""

    slot_code: str
    polygon_coords: list[tuple[float, float]]

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "SlotPolygon":
        code = str(raw["slot_code"]).strip()
        pts = [(float(pt[0]), float(pt[1])) for pt in raw["polygon_coords"]]
        if len(pts) < 3:
            raise ValueError(f"Slot '{code}' polygon_coords must have at least 3 vertices")
        return cls(slot_code=code, polygon_coords=pts)


@dataclass(frozen=True)
class VehicleDetection:
    """Bounding box phương tiện (x1, y1, x2, y2) phát hiện trên camera toàn cảnh."""

    bbox: tuple[float, float, float, float]
    confidence: float = 0.9
    class_id: int = 2


@dataclass(frozen=True)
class SlotEvaluationItem:
    """Kết quả đánh giá trạng thái của 1 ô đỗ khớp với SlotsStatusUpdateRequest."""

    slot_code: str
    status: str  # "EMPTY" | "OCCUPIED" | "MISPARKED"
    overlap_ratio: float
    conflicting_slot_codes: list[str] = field(default_factory=list)

    def to_webhook_dict(self) -> dict[str, Any]:
        item: dict[str, Any] = {
            "slot_code": self.slot_code,
            "status": self.status,
            "overlap_ratio": round(min(max(self.overlap_ratio, 0.0), 1.0), 4),
        }
        if self.status == "MISPARKED" and self.conflicting_slot_codes:
            item["conflicting_slot_codes"] = list(self.conflicting_slot_codes)
        return item


@dataclass(frozen=True)
class SlotFrameDecision:
    """Kết quả tổng hợp sau bộ lọc ổn định thời gian trên 1 frame camera toàn cảnh."""

    slots: list[SlotEvaluationItem]
    status_changed: bool
    has_new_misparked: bool
    should_dispatch: bool


# Tính toán Hình học Đa giác: Ưu tiên Shapely, có Fallback Sutherland-Hodgman

def _shoelace_area(pts: Sequence[tuple[float, float]]) -> float:
    n = len(pts)
    if n < 3:
        return 0.0
    acc = 0.0
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        acc += x1 * y2 - x2 * y1
    return abs(acc) * 0.5


def _clip_polygon_with_axis_rect(
    poly: Sequence[tuple[float, float]],
    rect: tuple[float, float, float, float],
) -> list[tuple[float, float]]:
    """
    Thuật toán Sutherland-Hodgman cắt đa giác bất kỳ bằng hình chữ nhật song song trục tọa độ
    (x_min, y_min, x_max, y_max). Chính xác tuyệt đối khi chạy không cần thư viện C++ Shapely.
    """
    rx1, ry1, rx2, ry2 = rect
    if rx2 <= rx1 or ry2 <= ry1:
        return []

    def clip_edge(
        vertices: Sequence[tuple[float, float]],
        inside_fn,
        intersect_fn,
    ) -> list[tuple[float, float]]:
        out: list[tuple[float, float]] = []
        if not vertices:
            return out
        prev = vertices[-1]
        prev_in = inside_fn(prev)
        for curr in vertices:
            curr_in = inside_fn(curr)
            if curr_in:
                if not prev_in:
                    out.append(intersect_fn(prev, curr))
                out.append(curr)
            elif prev_in:
                out.append(intersect_fn(prev, curr))
            prev, prev_in = curr, curr_in
        return out

    pts = list(poly)
    # 1. Cạnh trái x >= rx1
    pts = clip_edge(
        pts,
        lambda p: p[0] >= rx1,
        lambda a, b: (rx1, a[1] + (b[1] - a[1]) * (rx1 - a[0]) / (b[0] - a[0])),
    )
    # 2. Cạnh phải x <= rx2
    pts = clip_edge(
        pts,
        lambda p: p[0] <= rx2,
        lambda a, b: (rx2, a[1] + (b[1] - a[1]) * (rx2 - a[0]) / (b[0] - a[0])),
    )
    # 3. Cạnh trên y >= ry1
    pts = clip_edge(
        pts,
        lambda p: p[1] >= ry1,
        lambda a, b: (a[0] + (b[0] - a[0]) * (ry1 - a[1]) / (b[1] - a[1]), ry1),
    )
    # 4. Cạnh dưới y <= ry2
    pts = clip_edge(
        pts,
        lambda p: p[1] <= ry2,
        lambda a, b: (a[0] + (b[0] - a[0]) * (ry2 - a[1]) / (b[1] - a[1]), ry2),
    )
    return pts


def compute_slot_box_overlap_ratio(
    polygon_coords: Sequence[tuple[float, float]],
    bbox: tuple[float, float, float, float],
) -> float:
    """
    Tính tỷ lệ phần trăm diện tích ô đỗ bị chiếm bởi bounding box xe:
        overlap_ratio = Area(SlotPolygon ∩ VehicleBox) / Area(SlotPolygon)
    Giá trị luôn nằm trong [0.0, 1.0]. Dùng Shapely nếu đã cài đặt, fallback sang Sutherland-Hodgman.
    """
    try:
        from shapely.geometry import Polygon, box as shapely_box

        slot_poly = Polygon(polygon_coords)
        if not slot_poly.is_valid:
            slot_poly = slot_poly.buffer(0)
        slot_area = float(slot_poly.area)
        if slot_area <= 1e-6:
            return 0.0
        veh_box = shapely_box(bbox[0], bbox[1], bbox[2], bbox[3])
        if not slot_poly.intersects(veh_box):
            return 0.0
        inter_area = float(slot_poly.intersection(veh_box).area)
        return min(1.0, max(0.0, inter_area / slot_area))
    except ImportError:
        slot_area = _shoelace_area(polygon_coords)
        if slot_area <= 1e-6:
            return 0.0
        clipped = _clip_polygon_with_axis_rect(polygon_coords, bbox)
        inter_area = _shoelace_area(clipped)
        return min(1.0, max(0.0, inter_area / slot_area))


def classify_slots_instant(
    slots: Sequence[SlotPolygon],
    vehicles: Sequence[VehicleDetection],
    occupied_threshold: float = 0.30,
    misparked_threshold: float = 0.15,
) -> list[SlotEvaluationItem]:
    """
    Đánh giá tức thời trạng thái các ô đỗ trên 1 bức ảnh (ADR-005):
    - Nếu 1 xe có overlap_ratio >= misparked_threshold (0.15) trên >= 2 ô đỗ cùng lúc
      -> Tất cả các ô bị chiếc xe đó đè lên được gán MISPARKED kèm conflicting_slot_codes.
    - Các ô còn lại nếu có max(overlap_ratio) >= occupied_threshold (0.30) -> OCCUPIED.
    - Còn lại -> EMPTY.
    """
    if not slots:
        return []

    max_ratio_by_slot: dict[str, float] = {s.slot_code: 0.0 for s in slots}
    misparked_conflicts: dict[str, set[str]] = {s.slot_code: set() for s in slots}

    for veh in vehicles:
        overlapped_for_veh: list[tuple[str, float]] = []
        for s in slots:
            ratio = compute_slot_box_overlap_ratio(s.polygon_coords, veh.bbox)
            if ratio > max_ratio_by_slot[s.slot_code]:
                max_ratio_by_slot[s.slot_code] = ratio
            if ratio >= misparked_threshold:
                overlapped_for_veh.append((s.slot_code, ratio))

        if len(overlapped_for_veh) >= 2:
            conflict_codes = sorted(code for code, _ in overlapped_for_veh)
            for code in conflict_codes:
                misparked_conflicts[code].update(conflict_codes)

    results: list[SlotEvaluationItem] = []
    for s in slots:
        code = s.slot_code
        ratio = round(max_ratio_by_slot[code], 4)
        conflicts = sorted(misparked_conflicts[code])

        if conflicts:
            status = "MISPARKED"
        elif ratio >= occupied_threshold:
            status = "OCCUPIED"
        else:
            status = "EMPTY"

        results.append(
            SlotEvaluationItem(
                slot_code=code,
                status=status,
                overlap_ratio=ratio,
                conflicting_slot_codes=conflicts if status == "MISPARKED" else [],
            )
        )
    return results


@dataclass
class _SlotTemporalState:
    confirmed_status: str = "EMPTY"
    confirmed_conflicts: list[str] = field(default_factory=list)
    latest_ratio: float = 0.0
    pending_status: str | None = None
    pending_since_ts: float = 0.0


class SlotStateMonitor:
    """
    Bộ giám sát trạng thái ô đỗ theo thời gian thực cho camera OVERVIEW:
    - Chống nhiễu xe chạy ngang qua lối đi: chỉ chốt đổi trạng thái khi trạng thái mới duy trì
      liên tục >= stability_sec (mặc định 3.0s, đảm bảo tổng độ trễ cập nhật <= 5s theo DoD).
    - Kích hoạt gửi webhook ngay khi có thay đổi trạng thái đã chốt, hoặc định kỳ mỗi periodic_sync_sec (5.0s).
    """

    def __init__(
        self,
        slots: Sequence[SlotPolygon],
        occupied_threshold: float = 0.30,
        misparked_threshold: float = 0.15,
        stability_sec: float = 3.0,
        periodic_sync_sec: float = 5.0,
    ) -> None:
        self._slots: list[SlotPolygon] = list(slots)
        self.occupied_threshold = occupied_threshold
        self.misparked_threshold = misparked_threshold
        self.stability_sec = max(0.0, stability_sec)
        self.periodic_sync_sec = max(1.0, periodic_sync_sec)

        self._states: dict[str, _SlotTemporalState] = {
            s.slot_code: _SlotTemporalState() for s in self._slots
        }
        self._last_dispatch_ts: float | None = None

    @property
    def slots(self) -> list[SlotPolygon]:
        return list(self._slots)

    def update_polygons(self, new_slots: Sequence[SlotPolygon]) -> None:
        self._slots = list(new_slots)
        new_states: dict[str, _SlotTemporalState] = {}
        for s in self._slots:
            new_states[s.slot_code] = self._states.get(s.slot_code, _SlotTemporalState())
        self._states = new_states
        self._last_dispatch_ts = None

    def evaluate_frame(
        self,
        vehicles: Sequence[VehicleDetection],
        now_ts: float,
    ) -> SlotFrameDecision:
        instant_items = classify_slots_instant(
            slots=self._slots,
            vehicles=vehicles,
            occupied_threshold=self.occupied_threshold,
            misparked_threshold=self.misparked_threshold,
        )

        status_changed = False
        has_new_misparked = False
        confirmed_items: list[SlotEvaluationItem] = []

        for item in instant_items:
            st = self._states[item.slot_code]
            st.latest_ratio = item.overlap_ratio

            if item.status == st.confirmed_status:
                st.pending_status = None
                if item.status == "MISPARKED":
                    st.confirmed_conflicts = item.conflicting_slot_codes
            else:
                if st.pending_status != item.status:
                    st.pending_status = item.status
                    st.pending_since_ts = now_ts

                if (now_ts - st.pending_since_ts) >= self.stability_sec:
                    prev_status = st.confirmed_status
                    st.confirmed_status = item.status
                    st.confirmed_conflicts = (
                        item.conflicting_slot_codes if item.status == "MISPARKED" else []
                    )
                    st.pending_status = None
                    status_changed = True
                    if st.confirmed_status == "MISPARKED" and prev_status != "MISPARKED":
                        has_new_misparked = True

            confirmed_items.append(
                SlotEvaluationItem(
                    slot_code=item.slot_code,
                    status=st.confirmed_status,
                    overlap_ratio=st.latest_ratio,
                    conflicting_slot_codes=(
                        st.confirmed_conflicts if st.confirmed_status == "MISPARKED" else []
                    ),
                )
            )

        periodic_due = (
            self._last_dispatch_ts is None
            or (now_ts - self._last_dispatch_ts) >= self.periodic_sync_sec
        )
        should_dispatch = bool(confirmed_items) and (status_changed or periodic_due)
        if should_dispatch:
            self._last_dispatch_ts = now_ts

        return SlotFrameDecision(
            slots=confirmed_items,
            status_changed=status_changed,
            has_new_misparked=has_new_misparked,
            should_dispatch=should_dispatch,
        )


class OnnxVehicleDetector:
    """
    Bộ phát hiện xe (car, motorcycle, bus, truck) trên camera toàn cảnh dùng ONNX Runtime.
    Nếu chưa nạp file trọng số yolo11n_vehicle.onnx, trả về danh sách rỗng an toàn (không crash service).
    """

    def __init__(
        self,
        model_path: str,
        conf_threshold: float = 0.35,
        iou_threshold: float = 0.45,
        input_size: int = 640,
    ) -> None:
        self.model_path = model_path
        self.conf_threshold = conf_threshold
        self.iou_threshold = iou_threshold
        self.input_size = input_size
        self._session: Any = None
        self._input_name: str | None = None
        self._load_attempted = False

    @property
    def is_ready(self) -> bool:
        self._ensure_loaded()
        return self._session is not None

    def _ensure_loaded(self) -> None:
        if self._load_attempted:
            return
        self._load_attempted = True
        path = pathlib.Path(self.model_path)
        if not path.is_file():
            logger.info("Vehicle ONNX model not found at '%s' — waiting for weights or external boxes.", path)
            return
        try:
            import onnxruntime as ort

            providers = ["CPUExecutionProvider"]
            if "CUDAExecutionProvider" in ort.get_available_providers():
                providers.insert(0, "CUDAExecutionProvider")
            self._session = ort.InferenceSession(str(path), providers=providers)
            self._input_name = self._session.get_inputs()[0].name
            logger.info("Loaded Vehicle ONNX model from '%s'", path)
        except Exception as exc:
            logger.error("Failed to load Vehicle ONNX model: %s", exc)
            self._session = None

    def detect(self, frame_bgr: Any) -> list[VehicleDetection]:
        self._ensure_loaded()
        if self._session is None or frame_bgr is None or getattr(frame_bgr, "size", 0) == 0:
            return []

        import cv2
        import numpy as np

        h, w = frame_bgr.shape[:2]
        scale = min(self.input_size / float(w), self.input_size / float(h))
        nw, nh = int(round(w * scale)), int(round(h * scale))
        resized = cv2.resize(frame_bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)

        canvas = np.full((self.input_size, self.input_size, 3), 114, dtype=np.uint8)
        pad_x, pad_y = (self.input_size - nw) // 2, (self.input_size - nh) // 2
        canvas[pad_y : pad_y + nh, pad_x : pad_x + nw] = resized

        blob = cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        blob = np.transpose(blob, (2, 0, 1))[None, ...]

        outputs = self._session.run(None, {self._input_name: blob})[0]
        preds = np.squeeze(outputs)
        # Output YOLO COCO 80 classes: shape (84, 8400) -> transpose sang (8400, 84)
        if preds.ndim == 2 and preds.shape[0] < preds.shape[1] and preds.shape[0] <= 128:
            preds = preds.T

        boxes_xywh: list[list[float]] = []
        scores: list[float] = []
        cls_ids: list[int] = []

        for row in preds:
            if len(row) < 5:
                continue
            class_scores = row[4:]
            if len(class_scores) == 1:
                cls_id = 2
                conf = float(class_scores[0])
            else:
                cls_id = int(np.argmax(class_scores))
                if cls_id not in COCO_VEHICLE_CLASS_IDS:
                    continue
                conf = float(class_scores[cls_id])

            if conf < self.conf_threshold:
                continue

            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            x1 = max(0.0, (cx - bw / 2.0 - pad_x) / scale)
            y1 = max(0.0, (cy - bh / 2.0 - pad_y) / scale)
            x2 = min(float(w), (cx + bw / 2.0 - pad_x) / scale)
            y2 = min(float(h), (cy + bh / 2.0 - pad_y) / scale)
            if x2 - x1 >= 20 and y2 - y1 >= 20:
                boxes_xywh.append([x1, y1, x2 - x1, y2 - y1])
                scores.append(conf)
                cls_ids.append(cls_id)

        if not boxes_xywh:
            return []

        indices = cv2.dnn.NMSBoxes(boxes_xywh, scores, self.conf_threshold, self.iou_threshold)
        results: list[VehicleDetection] = []
        if len(indices) > 0:
            for idx in np.array(indices).flatten():
                i = int(idx)
                bx, by, bw, bh = boxes_xywh[i]
                results.append(
                    VehicleDetection(
                        bbox=(round(bx, 1), round(by, 1), round(bx + bw, 1), round(by + bh, 1)),
                        confidence=round(scores[i], 4),
                        class_id=cls_ids[i],
                    )
                )
        return results
