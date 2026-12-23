'use client';

import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Edit3,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api-client';
import { GateExitAlert, ParkingSession } from '@/lib/types';
import { ModalDialog } from './ModalDialog';

interface GateConsoleViewProps {
  sessions: ParkingSession[];
  latestEntry: ParkingSession | null;
  latestExitAlert: GateExitAlert | null;
  barrierOpenNotice: string | null;
  onManualCorrectPlate: (
    sessionId: string,
    correctedPlate: string,
    stage: 'ENTRY' | 'EXIT',
  ) => Promise<void>;
  onConfirmCheckout: (
    sessionId: string,
    incidentId?: string | null,
  ) => Promise<void>;
  onOpenManualBarrier: (reason: string) => void;
  onSimulateScenario: (
    scenario:
      | 'REGULAR_ENTRY_EXIT'
      | 'MOTORBIKE_2LINE_ENTRY_EXIT'
      | 'MONTHLY_PASS'
      | 'FUZZY_GLARE_EXIT',
  ) => void;
}

export function GateConsoleView({
  sessions,
  latestEntry,
  latestExitAlert,
  barrierOpenNotice,
  onManualCorrectPlate,
  onConfirmCheckout,
  onOpenManualBarrier,
  onSimulateScenario,
}: GateConsoleViewProps) {
  const captionId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PARKED' | 'COMPLETED'>('ALL');
  const [vehicleFilter, setVehicleFilter] = useState<'ALL' | 'CAR' | 'MOTORBIKE'>('ALL');

  const [editingSession, setEditingSession] = useState<ParkingSession | null>(null);
  const [correctedInput, setCorrectedInput] = useState('');
  const [editStage, setEditStage] = useState<'ENTRY' | 'EXIT'>('ENTRY');
  const [submitting, setSubmitting] = useState(false);

  const filteredSessions = sessions.filter((s) => {
    if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
    if (vehicleFilter !== 'ALL' && s.vehicle_type !== vehicleFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (
      s.plate_normalized.includes(q) ||
      s.plate_display.toUpperCase().includes(searchQuery.trim().toUpperCase())
    );
  });

  const openEditModal = (session: ParkingSession, stage: 'ENTRY' | 'EXIT' = 'ENTRY') => {
    setEditingSession(session);
    setCorrectedInput(session.plate_display);
    setEditStage(stage);
  };

  const handleSaveCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession || !correctedInput.trim()) return;
    setSubmitting(true);
    try {
      await onManualCorrectPlate(editingSession.id, correctedInput.trim(), editStage);
      setEditingSession(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Thanh Giả Lập Nhanh 3 Kịch Bản Cổng Vào/Ra */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-950/20 px-4 py-3">
        <div className="flex items-center gap-2 text-sm text-emerald-200">
          <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            <strong>Kiểm thử nhanh kịch bản cổng:</strong> Kích hoạt luồng sự kiện trực cổng thời gian thực
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSimulateScenario('REGULAR_ENTRY_EXIT')}
            className="rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:border-emerald-400 hover:bg-slate-800"
          >
            1A. Ô tô vé lượt (1 dòng)
          </button>
          <button
            type="button"
            onClick={() => onSimulateScenario('MOTORBIKE_2LINE_ENTRY_EXIT')}
            className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25"
          >
            1B. Xe máy 2 dòng (5.000đ)
          </button>
          <button
            type="button"
            onClick={() => onSimulateScenario('MONTHLY_PASS')}
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25"
          >
            2. Xe vé tháng (0đ)
          </button>
          <button
            type="button"
            onClick={() => onSimulateScenario('FUZZY_GLARE_EXIT')}
            className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25"
          >
            3. Xe ra lóa đèn (Fuzzy Match)
          </button>
          <button
            type="button"
            onClick={() => onOpenManualBarrier('Nhân viên trực cổng mở barrier khẩn cấp')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500"
          >
            <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
            Mở Barrier Thủ Công
          </button>
        </div>
      </section>

      {barrierOpenNotice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden="true" />
            {barrierOpenNotice}
          </span>
        </div>
      )}

      {/* Khung Đối Chiếu Song Song: Làn Vào (Trái) & Làn Ra + Fuzzy Match (Phải) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Cột 1: Làn Vào Real-time */}
        <article className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <ArrowDownLeft className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Làn Vào Trực Tiếp (CAM_ENTRY_01)
                </h2>
                <p className="text-xs text-slate-400">
                  Best-frame Majority Voting (5 frames) • Cooldown 15s
                </p>
              </div>
            </div>
            {latestEntry && (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                OCR {(latestEntry.entry_ocr_conf * 100).toFixed(1)}%
              </span>
            )}
          </div>

          {latestEntry ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                  <p className="border-b border-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-400">
                    ẢNH TOÀN CẢNH LÚC VÀO
                  </p>
                  {resolveMediaUrl(latestEntry.entry_panorama_url) ? (
                    <img
                      src={resolveMediaUrl(latestEntry.entry_panorama_url)!}
                      alt={`Ảnh toàn cảnh xe ${latestEntry.plate_display} vào cổng`}
                      className="aspect-video w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-video items-center justify-center text-xs text-slate-500">
                      Chưa có ảnh
                    </div>
                  )}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                  <p className="border-b border-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-400">
                    ẢNH CROP BIỂN SỐ ({latestEntry.plate_layout})
                  </p>
                  {resolveMediaUrl(latestEntry.entry_crop_url) ? (
                    <img
                      src={resolveMediaUrl(latestEntry.entry_crop_url)!}
                      alt={`Ảnh crop biển số ${latestEntry.plate_display}`}
                      className="aspect-video w-full object-contain bg-slate-950"
                    />
                  ) : (
                    <div className="flex aspect-video items-center justify-center text-xs text-slate-500">
                      Chưa có ảnh crop
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-2xl font-bold tracking-wider text-white">
                      {latestEntry.plate_display}
                    </span>
                    {latestEntry.is_monthly_pass && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        VÉ THÁNG 0đ
                      </span>
                    )}
                    {latestEntry.is_manual_corrected && (
                      <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-xs font-medium text-sky-300">
                        Đã sửa tay (HITL)
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Loại xe: <strong>{latestEntry.vehicle_type}</strong> • Giờ vào:{' '}
                    {new Date(latestEntry.entry_at).toLocaleTimeString('vi-VN')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openEditModal(latestEntry, 'ENTRY')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-sky-400 hover:text-white"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Sửa biển số
                </button>
              </div>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">
              Đang chờ sự kiện xe vào cổng...
            </p>
          )}
        </article>

        {/* Cột 2: Làn Ra & Đối Chiếu Mờ pg_trgm Fuzzy Match */}
        <article className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
                <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Làn Ra & Đối Chiếu Ảnh Vào – Ra (CAM_EXIT_01)
                </h2>
                <p className="text-xs text-slate-400">
                  Tự động tính phí hoặc gợi ý Top 3 phiên PARKED qua pg_trgm
                </p>
              </div>
            </div>
            {latestExitAlert && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  latestExitAlert.match_type === 'EXACT'
                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                }`}
              >
                {latestExitAlert.match_type === 'EXACT'
                  ? 'KHỚP 100% • ĐÃ MỞ CỔNG'
                  : 'CẦN XÁC NHẬN FUZZY MATCH'}
              </span>
            )}
          </div>

          {latestExitAlert ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                  <p className="border-b border-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-400">
                    ẢNH LÚC VÀO (ĐỐI CHIẾU)
                  </p>
                  {resolveMediaUrl(
                    latestExitAlert.entry_crop_url ||
                      latestExitAlert.fuzzy_candidates[0]?.entry_crop_url,
                  ) ? (
                    <img
                      src={
                        resolveMediaUrl(
                          latestExitAlert.entry_crop_url ||
                            latestExitAlert.fuzzy_candidates[0]?.entry_crop_url,
                        )!
                      }
                      alt="Ảnh đối chiếu lúc vào"
                      className="aspect-video w-full object-contain"
                    />
                  ) : (
                    <div className="flex aspect-video items-center justify-center text-xs text-slate-500">
                      Chưa chọn phiên vào
                    </div>
                  )}
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                  <p className="border-b border-slate-800 px-3 py-1.5 text-[11px] font-medium text-slate-400">
                    ẢNH CAMERA CỔNG RA HIỆN TẠI
                  </p>
                  {resolveMediaUrl(latestExitAlert.exit_crop_url) ? (
                    <img
                      src={resolveMediaUrl(latestExitAlert.exit_crop_url)!}
                      alt={`Ảnh xe ra ${latestExitAlert.detected_plate_display}`}
                      className="aspect-video w-full object-contain"
                    />
                  ) : (
                    <div className="flex aspect-video items-center justify-center text-xs text-slate-500">
                      Chưa có ảnh ra
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
                <div>
                  <span className="text-xs text-slate-400">OCR đọc tại cổng ra:</span>
                  <div className="font-mono text-2xl font-bold tracking-wider text-white">
                    {latestExitAlert.detected_plate_display}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-400">Phí thanh toán:</span>
                  <div className="text-2xl font-bold text-emerald-400">
                    {latestExitAlert.fee_amount !== null
                      ? `${latestExitAlert.fee_amount.toLocaleString('vi-VN')} đ`
                      : 'Chờ chốt phiên'}
                  </div>
                </div>
              </div>

              {/* Danh sách gợi ý Top 3 Fuzzy Match khi biển số ra lệch 1-2 ký tự */}
              {latestExitAlert.match_type !== 'EXACT' && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5">
                  <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Biển số ra lệch ký tự (OCR {(latestExitAlert.exit_ocr_conf * 100).toFixed(0)}%) — Gợi ý Top{' '}
                      {latestExitAlert.fuzzy_candidates.length} phiên PARKED từ pg_trgm:
                    </span>
                  </div>
                  <div className="space-y-2">
                    {latestExitAlert.fuzzy_candidates.map((cand) => {
                      const matchedSession = sessions.find((s) => s.id === cand.session_id);
                      return (
                        <div
                          key={cand.session_id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3 py-2"
                        >
                          <div>
                            <span className="font-mono text-base font-bold text-white">
                              {cand.plate_display}
                            </span>
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-medium text-amber-200">
                               Tương đồng {(cand.similarity_score * 100).toFixed(0)}%
                            </span>
                            <p className="text-[11px] text-slate-400">
                              Giờ vào: {new Date(cand.entry_at).toLocaleTimeString('vi-VN')}
                            </p>
                          </div>
                          <div className="flex gap-2">
                            {matchedSession && (
                              <button
                                type="button"
                                onClick={() => openEditModal(matchedSession, 'EXIT')}
                                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:border-sky-400"
                              >
                                Sửa nhãn & Lưu mẫu
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onConfirmCheckout(
                                  cand.session_id,
                                  latestExitAlert.incident_id,
                                )
                              }
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                            >
                              Xác nhận & Mở Cổng
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 text-center text-sm text-slate-500">
              <p>Chưa có sự kiện xe ra cổng mới.</p>
              <p className="mt-1 text-xs text-slate-400">
                Bấm nút <strong>&ldquo;3. Xe ra lóa đèn (Fuzzy Match)&rdquo;</strong> ở trên để xem luồng đối chiếu mờ pg_trgm.
              </p>
            </div>
          )}
        </article>
      </div>

      {/* Bảng Danh Sách Phiên Đỗ Xe (Responsive Container Table) */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">
            Danh Sách Phiên Gửi Xe ({filteredSessions.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm mờ biển số (vd: 30A123)..."
                aria-label="Tìm kiếm biển số xe"
                className="rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <select
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value as any)}
              aria-label="Lọc theo loại phương tiện"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">Mọi loại xe (Ô tô + Xe máy)</option>
              <option value="CAR">Chỉ Ô tô (CAR)</option>
              <option value="MOTORBIKE">Chỉ Xe máy (MOTORBIKE)</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Lọc trạng thái phiên đỗ"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="PARKED">Đang đỗ (PARKED)</option>
              <option value="COMPLETED">Đã ra (COMPLETED)</option>
            </select>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="table-wrapper rounded-xl border border-slate-800"
        >
          <table className="responsive-data-table text-left text-sm">
            <caption id={captionId} className="sr-only">
              Bảng danh sách các phiên xe đang đỗ và đã hoàn tất tại bãi xe
            </caption>
            <thead className="bg-slate-950 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">Biển số</th>
                <th className="px-4 py-3">Loại xe</th>
                <th className="px-4 py-3">Giờ vào</th>
                <th className="px-4 py-3">Độ tin cậy OCR</th>
                <th className="px-4 py-3">Phí / Vé</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredSessions.map((s) => (
                <tr key={s.id} className="transition hover:bg-slate-800/40">
                  <td data-label="Biển số" className="px-4 py-3 font-mono font-bold text-white">
                    {s.plate_display}
                    {s.is_manual_corrected && (
                      <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 font-sans text-[10px] text-sky-300">
                        HITL
                      </span>
                    )}
                  </td>
                  <td data-label="Loại xe" className="px-4 py-3 text-slate-300">
                    {s.vehicle_type === 'CAR' ? 'Ô tô' : 'Xe máy'} ({s.plate_layout})
                  </td>
                  <td data-label="Giờ vào" className="px-4 py-3 text-slate-300">
                    {new Date(s.entry_at).toLocaleString('vi-VN')}
                  </td>
                  <td data-label="Độ tin cậy OCR" className="px-4 py-3 text-slate-300">
                    {(s.entry_ocr_conf * 100).toFixed(1)}%
                  </td>
                  <td data-label="Phí / Vé" className="px-4 py-3">
                    {s.is_monthly_pass ? (
                      <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        Vé tháng (0đ)
                      </span>
                    ) : (
                      <span className="font-semibold text-slate-100">
                        {s.fee_amount.toLocaleString('vi-VN')} đ
                      </span>
                    )}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        s.status === 'PARKED'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(s, 'ENTRY')}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:border-sky-400"
                      >
                        Sửa tay
                      </button>
                      {s.status === 'PARKED' && (
                        <button
                          type="button"
                          onClick={() => onConfirmCheckout(s.id)}
                          className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          Cho xe ra
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Native <dialog> Sửa Biển Số Thủ Công -> Lưu ocr_feedback_samples */}
      <ModalDialog
        open={Boolean(editingSession)}
        title="Sửa Biển Số Thủ Công (Human-in-the-loop)"
        onClose={() => setEditingSession(null)}
      >
        {editingSession && (
          <form onSubmit={handleSaveCorrection} className="space-y-4">
            <p className="text-sm text-slate-300">
              Khi lưu chỉnh sửa, hệ thống sẽ tự động sao chép ảnh crop sang vùng lưu trữ vĩnh viễn{' '}
              <code>feedback/</code> và ghi nhận mẫu vào bảng <code>ocr_feedback_samples</code> để huấn luyện lại mô hình.
            </p>
            <div>
              <label
                htmlFor="corrected-plate-input"
                className="mb-1.5 block text-xs font-medium text-slate-400"
              >
                Biển số chính xác (Ví dụ: 30A-123.45 hoặc 29-B1 678.90)
              </label>
              <input
                id="corrected-plate-input"
                type="text"
                required
                autoFocus
                value={correctedInput}
                onChange={(e) => setCorrectedInput(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-lg font-bold uppercase text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {submitting ? 'Đang lưu...' : 'Lưu & Ghi mẫu Retrain'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
