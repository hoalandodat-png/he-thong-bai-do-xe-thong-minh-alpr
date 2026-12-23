from __future__ import annotations

import re
from dataclasses import dataclass
from statistics import median
from typing import Iterable, Sequence

# Regex hợp lệ bắt buộc theo src/contracts/api/webhooks.schema.json
CONTRACT_NORMALIZED_RE = re.compile(r"^[0-9]{2}[A-Z0-9]{4,9}$")

# Bảng sửa lỗi OCR nhầm chữ sang số (áp dụng cho 2 mã tỉnh đầu và 4-5 số cuối)
CHAR_TO_DIGIT = {
    "O": "0",
    "D": "0",
    "Q": "0",
    "U": "0",
    "I": "1",
    "L": "1",
    "Z": "2",
    "S": "5",
    "G": "6",
    "B": "8",
}

# Bảng sửa lỗi OCR nhầm số sang chữ (áp dụng cho ký tự seri chữ cái đầu tiên sau mã tỉnh)
DIGIT_TO_LETTER = {
    "0": "D",
    "1": "L",
    "2": "Z",
    "4": "A",
    "5": "S",
    "6": "G",
    "8": "B",
}

# Các mã seri 2 chữ đặc biệt của Ô tô tại Việt Nam
CAR_SPECIAL_SERIES = {"LD", "KT", "NG", "NN", "QT", "CD", "DA", "RM"}


@dataclass(frozen=True)
class OcrTextBox:
    """Một dòng/cụm ký tự từ PaddleOCR kèm polygon 4 đỉnh [[x,y], ...]."""

    text: str
    confidence: float
    box: Sequence[Sequence[float]]

    @property
    def center_x(self) -> float:
        return sum(pt[0] for pt in self.box) / max(len(self.box), 1)

    @property
    def center_y(self) -> float:
        return sum(pt[1] for pt in self.box) / max(len(self.box), 1)

    @property
    def height(self) -> float:
        ys = [pt[1] for pt in self.box]
        return max(ys) - min(ys) if ys else 0.0


@dataclass(frozen=True)
class NormalizedPlate:
    """Kết quả chuẩn hóa biển số Việt Nam khớp 100% giao ước webhook."""

    plate_raw: str
    plate_display: str
    plate_normalized: str
    plate_layout: str  # "1_LINE" | "2_LINE"
    vehicle_type: str  # "CAR" | "MOTORBIKE"
    ocr_conf: float


def _to_digits(segment: str) -> str:
    return "".join(CHAR_TO_DIGIT.get(ch, ch) for ch in segment)


def _to_letter(ch: str) -> str:
    return DIGIT_TO_LETTER.get(ch, ch)


def _format_serial_digits(serial: str) -> str:
    """Định dạng cụm 5 số thành 123.45, giữ nguyên nếu là 4 số (1234)."""
    if len(serial) == 5:
        return f"{serial[:3]}.{serial[3:]}"
    return serial


def assemble_ocr_boxes(boxes: Iterable[OcrTextBox]) -> tuple[str, str, float]:
    """
    Gom và sắp xếp các text box của PaddleOCR theo tọa độ y để phân biệt biển 1 dòng và 2 dòng.
    Trả về: (raw_text, plate_layout, weighted_confidence).
    """
    valid = [b for b in boxes if b.text and b.text.strip()]
    if not valid:
        return "", "1_LINE", 0.0

    total_chars = sum(len(b.text.strip()) for b in valid)
    avg_conf = (
        sum(b.confidence * len(b.text.strip()) for b in valid) / total_chars
        if total_chars > 0
        else 0.0
    )

    if len(valid) == 1:
        raw_single = valid[0].text.strip()
        layout = "2_LINE" if "\n" in raw_single else "1_LINE"
        return raw_single.replace("\n", " "), layout, round(min(max(avg_conf, 0.0), 1.0), 4)

    med_h = median([max(b.height, 1.0) for b in valid])
    sorted_by_y = sorted(valid, key=lambda b: b.center_y)
    y_spread = sorted_by_y[-1].center_y - sorted_by_y[0].center_y

    # Nếu khoảng cách tâm theo trục y vượt 45% chiều cao chữ -> biển vuông 2 dòng
    if y_spread > 0.45 * med_h:
        mid_y = (sorted_by_y[0].center_y + sorted_by_y[-1].center_y) / 2.0
        top_line = sorted([b for b in valid if b.center_y <= mid_y], key=lambda b: b.center_x)
        bottom_line = sorted([b for b in valid if b.center_y > mid_y], key=lambda b: b.center_x)
        top_txt = "".join(b.text.strip() for b in top_line)
        bot_txt = "".join(b.text.strip() for b in bottom_line)
        return f"{top_txt} {bot_txt}".strip(), "2_LINE", round(min(max(avg_conf, 0.0), 1.0), 4)

    ordered = sorted(valid, key=lambda b: b.center_x)
    return " ".join(b.text.strip() for b in ordered), "1_LINE", round(min(max(avg_conf, 0.0), 1.0), 4)


def normalize_vn_plate(
    raw_text: str,
    plate_layout: str = "1_LINE",
    ocr_conf: float = 0.9,
    hint_vehicle_type: str | None = None,
) -> NormalizedPlate | None:
    """
    Chuẩn hóa chuỗi OCR thô thành biển số Việt Nam hợp lệ (ô tô 1-2 dòng & xe máy 2 dòng).
    Trả về None nếu không khớp cấu trúc biển số Việt Nam hợp lệ.
    """
    if not raw_text or not raw_text.strip():
        return None

    layout = "2_LINE" if ("\n" in raw_text or plate_layout == "2_LINE") else "1_LINE"
    cleaned = raw_text.upper().replace("Đ", "D")
    alnum = re.sub(r"[^A-Z0-9]", "", cleaned)

    # Biển số VN ngắn nhất: 2 tỉnh + 1 chữ + 4 số = 7 ký tự; dài nhất: 29MD112345 = 10 ký tự
    if not (7 <= len(alnum) <= 10):
        return None

    # 1. Tách 2 chữ số mã tỉnh đầu tiên (11 -> 99)
    province = _to_digits(alnum[:2])
    if not province.isdigit() or not (10 <= int(province) <= 99):
        return None

    rest = alnum[2:]
    # Ký tự đầu tiên của seri luôn là chữ cái (A-Z)
    first_series_char = _to_letter(rest[0])
    if not first_series_char.isalpha():
        return None
    rest = first_series_char + rest[1:]

    series = ""
    serial_raw = ""
    inferred_vehicle = "CAR"

    # Trường hợp A: Xe máy điện seri MD + 1 số (ví dụ: 29-MD1 123.45 -> rest = MD112345, len=8 hoặc 7)
    if rest.startswith("MD") and len(rest) in {7, 8} and _to_digits(rest[2]).isdigit():
        series = "MD" + _to_digits(rest[2])
        serial_raw = _to_digits(rest[3:])
        inferred_vehicle = "MOTORBIKE"

    # Trường hợp B: Độ dài rest = 7 (seri 2 ký tự + 5 số cuối, ví dụ B112345, LD12345, AA12345)
    elif len(rest) == 7:
        second = rest[1]
        cand_serial = _to_digits(rest[2:])
        if second.isalpha():
            series = rest[:2]
            serial_raw = cand_serial
            inferred_vehicle = "CAR" if series in CAR_SPECIAL_SERIES else "MOTORBIKE"
        else:
            series = rest[0] + _to_digits(second)
            serial_raw = cand_serial
            inferred_vehicle = "MOTORBIKE"

    # Trường hợp C: Độ dài rest = 6 -> Có thể là Ô tô 1 chữ + 5 số (A12345) HOẶC Xe máy 2 ký tự + 4 số (B11234 / LD1234)
    elif len(rest) == 6:
        # Nếu ký tự thứ 2 rõ ràng là chữ cái thuộc mã đặc biệt (LD1234) -> seri 2 chữ + 4 số
        if rest[:2] in CAR_SPECIAL_SERIES and _to_digits(rest[2:]).isdigit():
            series = rest[:2]
            serial_raw = _to_digits(rest[2:])
            inferred_vehicle = "CAR"
        # Nếu hint là MOTORBIKE hoặc biển 2 dòng có dấu phân tách dạng "29-B1 1234"
        elif (
            hint_vehicle_type == "MOTORBIKE"
            or re.match(r"^[0-9OQDILZSBG]{2}[-.\s]*[A-Z0-9]{2}[\s-]+", cleaned)
        ) and _to_digits(rest[2:]).isdigit():
            second = rest[1] if rest[1].isalpha() else _to_digits(rest[1])
            series = rest[0] + second
            serial_raw = _to_digits(rest[2:])
            inferred_vehicle = "MOTORBIKE"
        else:
            # Mặc định phổ biến nhất: Ô tô biển 5 số (ví dụ 30A-123.45 -> A12345)
            series = rest[0]
            serial_raw = _to_digits(rest[1:])
            inferred_vehicle = "CAR"

    # Trường hợp D: Độ dài rest = 5 -> Ô tô biển 4 số cũ (ví dụ 30A-1234 -> A1234)
    elif len(rest) == 5:
        series = rest[0]
        serial_raw = _to_digits(rest[1:])
        inferred_vehicle = "CAR"
    else:
        return None

    if not serial_raw.isdigit() or len(serial_raw) not in {4, 5}:
        return None

    vehicle_type = (
        hint_vehicle_type
        if hint_vehicle_type in {"CAR", "MOTORBIKE"}
        else inferred_vehicle
    )
    plate_normalized = f"{province}{series}{serial_raw}"
    if not CONTRACT_NORMALIZED_RE.match(plate_normalized):
        return None

    formatted_serial = _format_serial_digits(serial_raw)
    if vehicle_type == "MOTORBIKE" or (len(series) >= 2 and series not in CAR_SPECIAL_SERIES):
        plate_display = f"{province}-{series} {formatted_serial}"
    else:
        plate_display = f"{province}{series}-{formatted_serial}"

    return NormalizedPlate(
        plate_raw=raw_text.strip()[:32],
        plate_display=plate_display,
        plate_normalized=plate_normalized,
        plate_layout=layout,
        vehicle_type=vehicle_type,
        ocr_conf=round(min(max(float(ocr_conf), 0.0), 1.0), 4),
    )
