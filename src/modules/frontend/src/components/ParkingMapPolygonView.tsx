'use client';

import React, { useState } from 'react';
import {
  AlertOctagon,
  Check,
  Lock,
  PenTool,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { ParkingSlot, ParkingZone, SlotStatus, UserRole } from '@/lib/types';

interface ParkingMapPolygonViewProps {
  zones: ParkingZone[];
  slots: ParkingSlot[];
  selectedZoneId: string;
  userRole: UserRole;
  onSelectZone: (zoneId: string) => void;
  onToggleSlotDemoStatus: (slotCode: string, nextStatus: SlotStatus) => void;
  onSaveNewPolygonSlot: (
    slotCode: string,
    polygonCoords: number[][],
    vehicleType: 'CAR' | 'MOTORBIKE',
  ) => Promise<void>;
  onSimulateMisparkedScenario: () => void;
}

const STATUS_STYLE: Record<
  SlotStatus,
  { fill: string; stroke: string; badge: string; label: string }
> = {
  EMPTY: {
    fill: 'rgba(16, 185, 129, 0.22)',
    stroke: '#10b981',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    label: 'TRỐNG (EMPTY)',
  },
  OCCUPIED: {
    fill: 'rgba(239, 68, 68, 0.28)',
    stroke: '#ef4444',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    label: 'CÓ XE (OCCUPIED)',
  },
  MISPARKED: {
    fill: 'rgba(245, 158, 11, 0.34)',
    stroke: '#f59e0b',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400',
    label: 'ĐỖ ĐÈ VẠCH (MISPARKED)',
  },
};

export function ParkingMapPolygonView({
  zones,
  slots,
  selectedZoneId,
  userRole,
  onSelectZone,
  onToggleSlotDemoStatus,
  onSaveNewPolygonSlot,
  onSimulateMisparkedScenario,
}: ParkingMapPolygonViewProps) {
  const canEditPolygons = userRole === 'ADMIN';
  const canSimulate = userRole === 'ADMIN' || userRole === 'OPERATOR';
  const [drawMode, setDrawMode] = useState(false);
  const [draftPoints, setDraftPoints] = useState<number[][]>([]);
  const [draftSlotCode, setDraftSlotCode] = useState('A-11');
  const [draftVehicleType, setDraftVehicleType] = useState<'CAR' | 'MOTORBIKE'>('CAR');
  const [savingPolygon, setSavingPolygon] = useState(false);

  const activeZone = zones.find((z) => z.id === selectedZoneId) || zones[0];
  const zoneSlots = slots.filter((s) => s.zone_id === activeZone?.id);
  const isMotoZone = activeZone?.vehicle_type === 'MOTORBIKE';

  const occupiedCount = zoneSlots.filter(
    (s) => s.status === 'OCCUPIED' || s.status === 'MISPARKED',
  ).length;
  const misparkedCount = zoneSlots.filter((s) => s.status === 'MISPARKED').length;
  const capacity = Math.max(1, activeZone?.capacity || zoneSlots.length || 10);
  const occupancyPct = Math.min(100, Math.round((occupiedCount / capacity) * 100));
  const isNearlyFull = occupancyPct >= (activeZone?.alert_threshold_pct || 90);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!drawMode) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1280);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 720);
    setDraftPoints((prev) => [...prev, [x, y]]);
  };

  const handleCommitPolygon = async () => {
    if (draftPoints.length < 3 || !draftSlotCode.trim()) return;
    setSavingPolygon(true);
    try {
      await onSaveNewPolygonSlot(
        draftSlotCode.trim().toUpperCase(),
        draftPoints,
        draftVehicleType,
      );
      setDraftPoints([]);
      setDrawMode(false);
    } finally {
      setSavingPolygon(false);
    }
  };

  const cycleStatus = (curr: SlotStatus): SlotStatus => {
    if (curr === 'EMPTY') return 'OCCUPIED';
    if (curr === 'OCCUPIED') return 'MISPARKED';
    return 'EMPTY';
  };

  return (
    <div className="space-y-6">
      {/* Thanh Chọn Khu Vực & Cảnh Báo Đầy Bãi > 90% */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {zones.map((z) => (
            <button
              key={z.id}
              type="button"
              onClick={() => {
                onSelectZone(z.id);
                const nextIsMoto = z.vehicle_type === 'MOTORBIKE';
                setDraftVehicleType(nextIsMoto ? 'MOTORBIKE' : 'CAR');
                setDraftSlotCode(nextIsMoto ? 'M-13' : 'A-11');
              }}
              className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                z.id === activeZone?.id
                  ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-600'
              }`}
            >
              {z.name}{' '}
              <span className="ml-1 rounded bg-slate-950/60 px-1.5 py-0.5 text-[11px] font-normal text-slate-300">
                {z.vehicle_type === 'MOTORBIKE' ? 'Xe máy' : 'Ô tô'}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canSimulate && (
            <button
              type="button"
              onClick={onSimulateMisparkedScenario}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              4. Giả lập Xe đỗ đè vạch 2 ô
            </button>
          )}
          {canEditPolygons ? (
            <button
              type="button"
              onClick={() => {
                setDrawMode((v) => !v);
                setDraftPoints([]);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                drawMode
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-sky-400'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
              {drawMode ? 'Thoát chế độ vẽ Polygon' : 'Admin: Vẽ Đa Giác Ô Đỗ'}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-400">
              <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              {userRole === 'GUARD'
                ? 'Chế độ Chỉ xem (Bảo vệ)'
                : 'Vẽ Polygon: Chỉ dành cho ADMIN'}
            </span>
          )}
        </div>
      </div>

      {isNearlyFull && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-2xl border border-rose-500/50 bg-rose-950/40 px-5 py-3.5 text-sm font-semibold text-rose-200"
        >
          <AlertOctagon className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
          <span>
            CẢNH BÁO ĐẦY BÃI: {activeZone?.name} đã đạt tỷ lệ lấp đầy {occupancyPct}% (vượt ngưỡng cảnh báo{' '}
            {activeZone?.alert_threshold_pct}%)!
          </span>
        </div>
      )}

      {/* Khung Bản Đồ Đa Giác Camera Toàn Cảnh 1280x720 */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 xl:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Bản Đồ Ô Đỗ Đa Giác Thời Gian Thực (Khung chuẩn 1280×720)
              </h2>
              <p className="text-xs text-slate-400">
                {drawMode
                  ? 'Click chuột lên mặt sân bên dưới để chấm tối thiểu 3 đỉnh đa giác cho ô đỗ mới.'
                  : canSimulate
                    ? 'Click vào từng ô đỗ trên sơ đồ để đổi thử trạng thái trực tiếp.'
                    : 'Sơ đồ vị trí đỗ thời gian thực dành cho Bảo vệ tuần tra (Chế độ Chỉ xem).'}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-3 w-3 rounded-sm bg-emerald-500" /> Trống
              </span>
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <span className="h-3 w-3 rounded-sm bg-rose-500" /> Có xe
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <span className="h-3 w-3 rounded-sm bg-amber-400" /> Đỗ sai vạch
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
            <svg
              viewBox="0 0 1280 720"
              onClick={handleSvgClick}
              role="img"
              aria-label="Sơ đồ đa giác vị trí các ô đỗ xe Khu A"
              className={`aspect-video w-full select-none ${
                drawMode ? 'cursor-crosshair' : 'cursor-pointer'
              }`}
            >
              {/* Nền mặt sân bãi xe & làn đường nội bộ */}
              <rect width="1280" height="720" fill="#0b1220" />
              <line
                x1="60"
                y1="380"
                x2="1220"
                y2="380"
                stroke="#334155"
                strokeWidth="3"
                strokeDasharray="18 14"
              />
              <text
                x="640"
                y="372"
                textAnchor="middle"
                fill="#475569"
                fontSize="16"
                fontFamily="monospace"
              >
                {isMotoZone
                  ? 'LỐI DẮT XE MÁY TẦNG 1 (CAM_OVERVIEW_B1 • 12 KHOANG XE MÁY)'
                  : 'LỐI ĐI NỘI BỘ BÃI Ô TÔ (CAM_OVERVIEW_A1 • 10 Ô ĐỖ)'}
              </text>

              {zoneSlots.map((slot) => {
                const st = STATUS_STYLE[slot.status];
                const pointsAttr = slot.polygon_coords
                  .map((pt) => `${pt[0]},${pt[1]}`)
                  .join(' ');
                const cx =
                  slot.polygon_coords.reduce((s, p) => s + p[0], 0) /
                  Math.max(1, slot.polygon_coords.length);
                const cy =
                  slot.polygon_coords.reduce((s, p) => s + p[1], 0) /
                  Math.max(1, slot.polygon_coords.length);

                return (
                  <g
                    key={slot.id}
                    onClick={(ev) => {
                      if (drawMode || !canSimulate) return;
                      ev.stopPropagation();
                      onToggleSlotDemoStatus(slot.slot_code, cycleStatus(slot.status));
                    }}
                  >
                    <polygon
                      points={pointsAttr}
                      fill={st.fill}
                      stroke={st.stroke}
                      strokeWidth={slot.status === 'MISPARKED' ? 4 : 2.5}
                    />
                    <text
                      x={cx}
                      y={cy - 6}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize="24"
                      fontWeight="700"
                      fontFamily="monospace"
                    >
                      {slot.slot_code}
                    </text>
                    <text
                      x={cx}
                      y={cy + 22}
                      textAnchor="middle"
                      fill="#cbd5e1"
                      fontSize="14"
                      fontFamily="sans-serif"
                    >
                      {slot.status === 'EMPTY'
                        ? 'TRỐNG'
                        : `${slot.status} (${Math.round(slot.overlap_ratio * 100)}%)`}
                    </text>
                  </g>
                );
              })}

              {/* Đa giác nháp đang chấm điểm trong chế độ Admin */}
              {draftPoints.length > 0 && (
                <g>
                  <polygon
                    points={draftPoints.map((p) => `${p[0]},${p[1]}`).join(' ')}
                    fill="rgba(56, 189, 248, 0.25)"
                    stroke="#38bdf8"
                    strokeWidth="3"
                    strokeDasharray="8 6"
                  />
                  {draftPoints.map((pt, idx) => (
                    <circle
                      key={idx}
                      cx={pt[0]}
                      cy={pt[1]}
                      r="7"
                      fill="#38bdf8"
                      stroke="#0f172a"
                      strokeWidth="2"
                    />
                  ))}
                </g>
              )}
            </svg>
          </div>

          {drawMode && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-950/30 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="slot-code-input" className="text-xs font-medium text-sky-200">
                  Mã ô/khoang:
                </label>
                <input
                  id="slot-code-input"
                  type="text"
                  value={draftSlotCode}
                  onChange={(e) => setDraftSlotCode(e.target.value)}
                  className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-sm font-bold uppercase text-white"
                />
                <select
                  value={draftVehicleType}
                  onChange={(e) =>
                    setDraftVehicleType(e.target.value as 'CAR' | 'MOTORBIKE')
                  }
                  aria-label="Chọn loại phương tiện cho ô đỗ mới"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200"
                >
                  <option value="CAR">Ô tô (CAR)</option>
                  <option value="MOTORBIKE">Xe máy (MOTORBIKE)</option>
                </select>
                <span className="text-xs text-sky-300">
                  Đã chấm: <strong>{draftPoints.length}</strong> đỉnh
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDraftPoints([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Xóa điểm
                </button>
                <button
                  type="button"
                  disabled={draftPoints.length < 3 || savingPolygon}
                  onClick={handleCommitPolygon}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Lưu Polygon ({draftPoints.length}/3+)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Cột Tóm Tắt Sức Chứa & Danh Sách Ô Đỗ */}
        <aside className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div>
            <h3 className="text-base font-semibold text-white">{activeZone?.name}</h3>
            <p className="mt-1 text-xs text-slate-400">
              Đang chiếm chỗ: <strong>{occupiedCount}</strong> / {capacity} ô ({occupancyPct}%)
            </p>
            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all ${
                  isNearlyFull ? 'bg-rose-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${occupancyPct}%` }}
              />
            </div>
            {misparkedCount > 0 && (
              <p className="mt-2 text-xs font-medium text-amber-300">
                ⚠ Có {misparkedCount} ô đang bị xe đỗ đè vạch (MISPARKED)
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2">
            {zoneSlots.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={!canSimulate}
                onClick={() =>
                  canSimulate &&
                  onToggleSlotDemoStatus(s.slot_code, cycleStatus(s.status))
                }
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                  canSimulate ? 'hover:brightness-110' : 'cursor-default'
                } ${STATUS_STYLE[s.status].badge}`}
              >
                <span className="font-mono text-base font-bold">{s.slot_code}</span>
                <span className="mt-0.5 text-[11px] font-medium">
                  {STATUS_STYLE[s.status].label}
                </span>
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
