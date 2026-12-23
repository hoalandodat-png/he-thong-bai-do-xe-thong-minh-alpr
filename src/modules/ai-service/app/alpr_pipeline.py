from __future__ import annotations

import logging
import pathlib
from dataclasses import dataclass
from typing import Any, Callable, Sequence

from .config import Settings
from .vn_plate import NormalizedPlate, OcrTextBox, assemble_ocr_boxes, normalize_vn_plate

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PlateDetection:
    """Khung phát hiện biển số trên ảnh gốc (tọa độ pixel x1, y1, x2, y2)."""

    bbox: tuple[int, int, int, int]
    confidence: float
    track_id: int = 1


@dataclass(frozen=True)
class AlprPrediction:
    """Kết quả nhận diện biển số hoàn chỉnh trên 1 bức ảnh hoặc frame."""

    plate: NormalizedPlate
    bbox: tuple[int, int, int, int]
    det_conf: float
    track_id: int
    crop_image: Any


def preprocess_plate_crop(crop_bgr: Any) -> Any:
    """
    Tiền xử lý ảnh crop biển số bằng OpenCV (ADR-002):
    1. Phóng to nhẹ nếu ảnh quá nhỏ (< 160px chiều ngang) để tăng độ chính xác PaddleOCR.
    2. Cân bằng sáng thích nghi CLAHE trên kênh L (không gian màu LAB) trị ảnh lóa đèn / tối.
    3. Ước lượng góc nghiêng (deskew) qua Sobel cạnh ngang và xoay thẳng nếu lệch 2..25 độ.
    """
    try:
        import cv2
        import numpy as np
    except ImportError:
        return crop_bgr

    if crop_bgr is None or getattr(crop_bgr, "size", 0) == 0:
        return crop_bgr

    img = crop_bgr.copy()
    h, w = img.shape[:2]
    if w < 200 and w > 0 and h > 0:
        scale = 200.0 / float(w)
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
        h, w = img.shape[:2]

    # CLAHE cân bằng sáng cục bộ
    if len(img.shape) == 3 and img.shape[2] == 3:
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
        l_chan, a_chan, b_chan = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        l_eq = clahe.apply(l_chan)
        img = cv2.cvtColor(cv2.merge((l_eq, a_chan, b_chan)), cv2.COLOR_LAB2BGR)

    # Deskew nhẹ qua HoughLinesP trên biên ngang của khung biển số
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if len(img.shape) == 3 else img
    edges = cv2.Canny(gray, 60, 180)
    lines = cv2.HoughLinesP(
        edges, 1, np.pi / 180.0, threshold=max(30, w // 5), minLineLength=max(20, w // 3), maxLineGap=10
    )
    if lines is not None and len(lines) > 0:
        angles: list[float] = []
        for line in lines[:, 0]:
            dx = float(line[2] - line[0])
            dy = float(line[3] - line[1])
            if abs(dx) > 1e-3:
                ang = float(np.degrees(np.arctan2(dy, dx)))
                if -25.0 <= ang <= 25.0:
                    angles.append(ang)
        if angles:
            median_angle = float(np.median(angles))
            if abs(median_angle) >= 1.5:
                center = (w // 2, h // 2)
                rot_mat = cv2.getRotationMatrix2D(center, median_angle, 1.0)
                img = cv2.warpAffine(
                    img, rot_mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
                )

    return img


class OnnxPlateDetector:
    """
    Bộ phát hiện khung biển số dùng ONNX Runtime (chạy file best.onnx từ YOLO11 fine-tuned).
    Nếu chưa có best.onnx trong môi trường dev, tự chuyển sang chế độ fallback toàn khung / contour.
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
            logger.warning("ONNX model file not found at '%s' — running in fallback crop mode.", path)
            return
        try:
            import onnxruntime as ort

            providers = ["CPUExecutionProvider"]
            available = ort.get_available_providers()
            if "CUDAExecutionProvider" in available:
                providers.insert(0, "CUDAExecutionProvider")
            self._session = ort.InferenceSession(str(path), providers=providers)
            self._input_name = self._session.get_inputs()[0].name
            logger.info("Loaded YOLO ONNX model from '%s' with providers=%s", path, providers)
        except Exception as exc:
            logger.error("Failed to initialize ONNX Runtime session: %s", exc)
            self._session = None

    def detect(self, frame_bgr: Any) -> list[PlateDetection]:
        self._ensure_loaded()
        if frame_bgr is None or getattr(frame_bgr, "size", 0) == 0:
            return []

        h, w = frame_bgr.shape[:2]
        if self._session is None:
            # Fallback an toàn khi nhận ảnh chụp cận biển số từ điện thoại bảo vệ hoặc môi trường dev chưa nạp best.onnx
            return [PlateDetection(bbox=(0, 0, w, h), confidence=0.5, track_id=1)]

        import cv2
        import numpy as np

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
        # Chuẩn output YOLOv8/YOLO11 cho 1 class: shape (5, 8400) -> transpose thành (8400, 5)
        if preds.ndim == 2 and preds.shape[0] < preds.shape[1] and preds.shape[0] <= 32:
            preds = preds.T

        boxes_xywh: list[list[float]] = []
        scores: list[float] = []
        for row in preds:
            if len(row) < 5:
                continue
            conf = float(np.max(row[4:]))
            if conf < self.conf_threshold:
                continue
            cx, cy, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
            x1 = max(0.0, (cx - bw / 2.0 - pad_x) / scale)
            y1 = max(0.0, (cy - bh / 2.0 - pad_y) / scale)
            x2 = min(float(w), (cx + bw / 2.0 - pad_x) / scale)
            y2 = min(float(h), (cy + bh / 2.0 - pad_y) / scale)
            if x2 - x1 >= 16 and y2 - y1 >= 10:
                boxes_xywh.append([x1, y1, x2 - x1, y2 - y1])
                scores.append(conf)

        if not boxes_xywh:
            return []

        indices = cv2.dnn.NMSBoxes(boxes_xywh, scores, self.conf_threshold, self.iou_threshold)
        results: list[PlateDetection] = []
        if len(indices) > 0:
            for idx in np.array(indices).flatten():
                bx, by, bw, bh = boxes_xywh[int(idx)]
                results.append(
                    PlateDetection(
                        bbox=(int(bx), int(by), int(bx + bw), int(by + bh)),
                        confidence=round(scores[int(idx)], 4),
                        track_id=1,
                    )
                )
        return results


class PaddlePlateOcr:
    """Wrapper lazy-loading cho PaddleOCR, tách kết quả thành danh sách OcrTextBox."""

    def __init__(self) -> None:
        self._ocr: Any = None
        self._load_attempted = False

    @property
    def is_ready(self) -> bool:
        return self._ocr is not None

    def _ensure_loaded(self) -> None:
        if self._load_attempted:
            return
        self._load_attempted = True
        try:
            from paddleocr import PaddleOCR

            self._ocr = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
            logger.info("Initialized PaddleOCR engine successfully.")
        except Exception as exc:
            logger.warning("PaddleOCR unavailable in current environment: %s", exc)
            self._ocr = None

    def read_boxes(self, crop_bgr: Any) -> list[OcrTextBox]:
        self._ensure_loaded()
        if self._ocr is None or crop_bgr is None:
            return []

        raw_res = self._ocr.ocr(crop_bgr, cls=True)
        boxes: list[OcrTextBox] = []
        if not raw_res:
            return boxes

        lines = raw_res[0] if isinstance(raw_res, list) and raw_res and isinstance(raw_res[0], list) else raw_res
        if not lines:
            return boxes

        for item in lines:
            if not item or len(item) < 2:
                continue
            coords, (txt, conf) = item[0], item[1]
            boxes.append(OcrTextBox(text=str(txt), confidence=float(conf), box=coords))
        return boxes


class AlprPipeline:
    """
    Pipeline đầu-cuối:
    Frame BGR -> YOLO ONNX Detect -> Crop & OpenCV Preprocess (CLAHE + Deskew)
    -> PaddleOCR -> Gom dòng 1_LINE / 2_LINE -> Chuẩn hóa Regex Biển số VN.
    Cho phép truyền detector_fn / ocr_fn tùy chỉnh để viết unit test độc lập.
    """

    def __init__(
        self,
        settings: Settings,
        detector: OnnxPlateDetector | None = None,
        ocr_reader: PaddlePlateOcr | None = None,
        ocr_fn: Callable[[Any], Sequence[OcrTextBox]] | None = None,
    ) -> None:
        self.settings = settings
        self.detector = detector or OnnxPlateDetector(
            model_path=settings.yolo_onnx_model_path,
            conf_threshold=settings.yolo_conf_threshold,
            iou_threshold=settings.yolo_iou_threshold,
        )
        self.ocr_reader = ocr_reader or PaddlePlateOcr()
        self._custom_ocr_fn = ocr_fn

    def process_frame(
        self,
        frame_bgr: Any,
        hint_vehicle_type: str | None = None,
        detections_override: Sequence[PlateDetection] | None = None,
    ) -> list[AlprPrediction]:
        if frame_bgr is None:
            return []

        detections = (
            list(detections_override)
            if detections_override is not None
            else self.detector.detect(frame_bgr)
        )
        predictions: list[AlprPrediction] = []

        for det in detections:
            x1, y1, x2, y2 = det.bbox
            crop = (
                frame_bgr[y1:y2, x1:x2]
                if hasattr(frame_bgr, "__getitem__") and hasattr(frame_bgr, "shape")
                else frame_bgr
            )
            enhanced_crop = preprocess_plate_crop(crop)
            boxes = (
                list(self._custom_ocr_fn(enhanced_crop))
                if self._custom_ocr_fn is not None
                else self.ocr_reader.read_boxes(enhanced_crop)
            )
            if not boxes:
                continue

            raw_text, layout, ocr_conf = assemble_ocr_boxes(boxes)
            normalized = normalize_vn_plate(
                raw_text=raw_text,
                plate_layout=layout,
                ocr_conf=ocr_conf,
                hint_vehicle_type=hint_vehicle_type,
            )
            if normalized is not None:
                predictions.append(
                    AlprPrediction(
                        plate=normalized,
                        bbox=det.bbox,
                        det_conf=det.confidence,
                        track_id=det.track_id,
                        crop_image=enhanced_crop,
                    )
                )

        return predictions
