export type BillingMode = 'PER_BLOCK' | 'FLAT_TURN' | 'DAY_NIGHT';

export interface PricingRuleRecord {
  id: string;
  vehicle_type: 'CAR' | 'MOTORBIKE';
  billing_mode: BillingMode;
  free_minutes: number;
  first_block_minutes: number;
  first_block_fee: number;
  next_block_minutes: number;
  next_block_fee: number;
  night_surcharge: number;
  daily_cap_fee: number | null;
}

export interface FeeCalculationInput {
  entryAt: Date;
  exitAt: Date;
  isMonthlyPass: boolean;
  rule: PricingRuleRecord | null;
}

export interface FeeCalculationResult {
  feeAmount: number;
  durationMinutes: number;
  appliedFreeGrace: boolean;
  includesNightSurcharge: boolean;
}

/**
 * Kiểm tra khoảng gửi xe [entryAt, exitAt] có rơi vào khung giờ đêm (22:00 - 06:00 giờ Việt Nam UTC+7) hay không.
 */
export function spansNightHoursVn(entryAt: Date, exitAt: Date): boolean {
  const startMs = entryAt.getTime();
  const endMs = Math.max(startMs, exitAt.getTime());
  const durationHours = (endMs - startMs) / (1000 * 60 * 60);
  if (durationHours >= 16) {
    return true;
  }

  // Duyệt bước 30 phút theo giờ VN (UTC+7)
  const stepMs = 30 * 60 * 1000;
  const vnOffsetMs = 7 * 60 * 60 * 1000;
  for (let t = startMs; t <= endMs; t += stepMs) {
    const vnHour = new Date(t + vnOffsetMs).getUTCHours();
    if (vnHour >= 22 || vnHour < 6) {
      return true;
    }
  }
  const endVnHour = new Date(endMs + vnOffsetMs).getUTCHours();
  return endVnHour >= 22 || endVnHour < 6;
}

/**
 * Engine tính phí đỗ xe chuẩn hóa theo bảng pricing_rules:
 * 1. Vé tháng hợp lệ (isMonthlyPass = true) -> 0đ.
 * 2. Thời gian đỗ <= free_minutes -> 0đ.
 * 3. Hỗ trợ đầy đủ 3 chế độ: PER_BLOCK, DAY_NIGHT, FLAT_TURN + phụ thu đêm + trần phí theo chu kỳ 24h.
 */
export function calculateParkingFee(input: FeeCalculationInput): FeeCalculationResult {
  const diffMs = Math.max(0, input.exitAt.getTime() - input.entryAt.getTime());
  const durationMinutes = Math.ceil(diffMs / 60000);

  if (input.isMonthlyPass || !input.rule) {
    return {
      feeAmount: 0,
      durationMinutes,
      appliedFreeGrace: false,
      includesNightSurcharge: false,
    };
  }

  const { rule } = input;
  if (durationMinutes <= rule.free_minutes) {
    return {
      feeAmount: 0,
      durationMinutes,
      appliedFreeGrace: true,
      includesNightSurcharge: false,
    };
  }

  const hasNight = rule.night_surcharge > 0 && spansNightHoursVn(input.entryAt, input.exitAt);
  let rawFee = 0;

  if (rule.billing_mode === 'FLAT_TURN') {
    rawFee = rule.first_block_fee + (hasNight ? rule.night_surcharge : 0);
  } else if (rule.billing_mode === 'DAY_NIGHT') {
    const blocks =
      durationMinutes <= rule.first_block_minutes
        ? 0
        : Math.ceil((durationMinutes - rule.first_block_minutes) / Math.max(1, rule.next_block_minutes));
    rawFee = rule.first_block_fee + blocks * rule.next_block_fee + (hasNight ? rule.night_surcharge : 0);
  } else {
    // PER_BLOCK (ví dụ Ô tô: 120 phút đầu 25.000đ, mỗi 60 phút tiếp theo +10.000đ)
    const extraMinutes = Math.max(0, durationMinutes - rule.first_block_minutes);
    const extraBlocks =
      extraMinutes > 0 ? Math.ceil(extraMinutes / Math.max(1, rule.next_block_minutes)) : 0;
    rawFee = rule.first_block_fee + extraBlocks * rule.next_block_fee + (hasNight ? rule.night_surcharge : 0);
  }

  if (rule.daily_cap_fee !== null && rule.daily_cap_fee !== undefined && rule.daily_cap_fee >= 0) {
    const daysCount = Math.max(1, Math.ceil(durationMinutes / (24 * 60)));
    const maxAllowed = daysCount * rule.daily_cap_fee;
    rawFee = Math.min(rawFee, maxAllowed);
  }

  return {
    feeAmount: Math.max(0, Math.round(rawFee)),
    durationMinutes,
    appliedFreeGrace: false,
    includesNightSurcharge: hasNight,
  };
}
