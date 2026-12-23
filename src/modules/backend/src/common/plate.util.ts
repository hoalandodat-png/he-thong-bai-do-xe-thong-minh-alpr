export const OBJECT_KEY_REGEX =
  /^(sessions|incidents|feedback)\/[A-Za-z0-9._/-]+\.(jpg|jpeg|png)$/;

export const NORMALIZED_PLATE_REGEX = /^[0-9]{2}[A-Z0-9]{4,9}$/;

/**
 * Chuẩn hóa biển số bất kỳ ("30A-123.45", "29-MĐ1 123.45") về chuỗi A-Z0-9 viết hoa liền nhau ("30A12345", "29MD112345")
 * phục vụ đối chiếu chính xác và tìm kiếm mờ pg_trgm.
 */
export function normalizePlateCode(raw: string): string {
  if (!raw) {
    return '';
  }
  return raw
    .toUpperCase()
    .replace(/Đ/g, 'D')
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Định dạng hiển thị biển số VN thân thiện từ chuỗi đã nhập hoặc đã chuẩn hóa.
 */
export function formatPlateDisplay(input: string, vehicleType?: 'CAR' | 'MOTORBIKE'): string {
  const trimmed = (input || '').trim().toUpperCase().replace(/Đ/g, 'D');
  const norm = normalizePlateCode(trimmed);
  if (norm.length < 7) {
    return trimmed;
  }

  const province = norm.slice(0, 2);
  const rest = norm.slice(2);
  const carSpecial = new Set(['LD', 'KT', 'NG', 'NN', 'QT', 'CD', 'DA', 'RM']);

  if (rest.startsWith('MD') && rest.length >= 7) {
    const series = rest.slice(0, 3);
    const serial = rest.slice(3);
    const fmtSerial = serial.length === 5 ? `${serial.slice(0, 3)}.${serial.slice(3)}` : serial;
    return `${province}-${series} ${fmtSerial}`;
  }

  if (rest.length === 7) {
    const series = rest.slice(0, 2);
    const serial = rest.slice(2);
    const fmtSerial = `${serial.slice(0, 3)}.${serial.slice(3)}`;
    if (carSpecial.has(series) && vehicleType !== 'MOTORBIKE') {
      return `${province}${series}-${fmtSerial}`;
    }
    return `${province}-${series} ${fmtSerial}`;
  }

  if (rest.length === 6) {
    if (vehicleType === 'MOTORBIKE') {
      return `${province}-${rest.slice(0, 2)} ${rest.slice(2)}`;
    }
    return `${province}${rest[0]}-${rest.slice(1, 4)}.${rest.slice(4)}`;
  }

  if (rest.length === 5) {
    return `${province}${rest[0]}-${rest.slice(1)}`;
  }

  return trimmed;
}

/**
 * Tính điểm tương đồng Trigram tương đương hàm similarity() của PostgreSQL pg_trgm
 * (dùng làm tiện ích đối chiếu phụ trợ & kiểm thử đơn vị không cần mở DB thật).
 */
export function computeTrigramSimilarity(a: string, b: string): number {
  const toTrigrams = (s: string): Set<string> => {
    const clean = normalizePlateCode(s);
    if (!clean) return new Set();
    const padded = `  ${clean} `;
    const set = new Set<string>();
    for (let i = 0; i <= padded.length - 3; i += 1) {
      set.add(padded.slice(i, i + 3));
    }
    return set;
  };

  const ta = toTrigrams(a);
  const tb = toTrigrams(b);
  if (ta.size === 0 && tb.size === 0) return 1;
  if (ta.size === 0 || tb.size === 0) return 0;

  let inter = 0;
  for (const g of ta) {
    if (tb.has(g)) inter += 1;
  }
  const union = ta.size + tb.size - inter;
  return Number((inter / union).toFixed(4));
}
