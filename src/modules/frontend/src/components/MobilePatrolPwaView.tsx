'use client';

import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { resolveMediaUrl } from '@/lib/api-client';
import { OperationalIncident, ParkingSession } from '@/lib/types';
import { ModalDialog } from './ModalDialog';

export interface PatrolLookupResult {
  recognized: boolean;
  plate_normalized: string | null;
  active_session: ParkingSession | null;
  is_monthly_pass: boolean;
  note?: string;
}

interface MobilePatrolPwaViewProps {
  incidents: OperationalIncident[];
  onPatrolLookup: (file: File | null, manualPlate: string) => Promise<PatrolLookupResult>;
  onResolveWithPhoto: (
    incidentId: string,
    note: string,
    photoFile: File | null,
  ) => Promise<void>;
}

/**
 * Chế độ Mobile Responsive / PWA (375px - 430px) dành riêng cho Bảo vệ tuần tra:
 * - Sử dụng <input type="file" accept="image/*" capture="environment"> (ADR-006)
 *   để mở trực tiếp Camera gốc của điện thoại qua mạng Wi-Fi LAN HTTP mà không bị chặn getUserMedia.
 */
export function MobilePatrolPwaView({
  incidents,
  onPatrolLookup,
  onResolveWithPhoto,
}: MobilePatrolPwaViewProps) {
  const [manualPlate, setManualPlate] = useState('');
  const [capturePreview, setCapturePreview] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<PatrolLookupResult | null>(null);

  const [resolvingInc, setResolvingInc] = useState<OperationalIncident | null>(null);
  const [resolveNote, setResolveNote] = useState('Đã nhắc nhở và hướng dẫn đỗ lại đúng ô');
  const [resolveFile, setResolveFile] = useState<File | null>(null);
  const [resolvePreview, setResolvePreview] = useState<string | null>(null);
  const [submittingResolve, setSubmittingResolve] = useState(false);

  const openIncidents = incidents.filter((i) => i.status === 'OPEN');

  const handleCameraPlateCapture = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    setCapturePreview(URL.createObjectURL(file));
    setLookupLoading(true);
    try {
      const res = await onPatrolLookup(file, manualPlate);
      setLookupResult(res);
    } finally {
      setLookupLoading(false);
    }
  };

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPlate.trim()) return;
    setLookupLoading(true);
    try {
      const res = await onPatrolLookup(null, manualPlate.trim());
      setLookupResult(res);
    } finally {
      setLookupLoading(false);
    }
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingInc) return;
    setSubmittingResolve(true);
    try {
      await onResolveWithPhoto(resolvingInc.id, resolveNote, resolveFile);
      setResolvingInc(null);
      setResolveFile(null);
      setResolvePreview(null);
    } finally {
      setSubmittingResolve(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-5">
      {/* Banner PWA Bảo vệ Tuần tra */}
      <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/50 to-slate-900 p-4">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-white">
              Thiết Bị Tuần Tra Bảo Vệ (Mobile PWA)
            </h2>
            <p className="text-xs text-slate-300">
              Chụp biển số tra cứu nhanh & chụp hiện trường đóng sự cố qua LAN
            </p>
          </div>
        </div>
      </div>

      {/* Khối 1: Chụp Ảnh Biển Số Tra Cứu Nhanh (POST /patrol/lookup-plate) */}
      <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <h3 className="text-sm font-semibold text-white">
          1. Chụp Ảnh Tra Cứu Biển Số Tại Bãi
        </h3>

        <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500 active:scale-[0.99]">
          <Camera className="h-5 w-5" aria-hidden="true" />
          <span>Mở Camera Chụp Biển Số Xe</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleCameraPlateCapture}
            className="sr-only"
          />
        </label>

        <form onSubmit={handleManualSearch} className="flex gap-2">
          <input
            type="text"
            value={manualPlate}
            onChange={(e) => setManualPlate(e.target.value)}
            placeholder="Nhập biển ô tô / xe máy (vd: 59-X3 123.45)..."
            aria-label="Nhập biển số cần tra cứu"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm uppercase text-white placeholder:font-sans placeholder:normal-case placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={lookupLoading}
            aria-label="Tra cứu biển số"
            className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
          <span>Thử nhanh:</span>
          {['30A-123.45', '59-X3 123.45', '29-MD1 123.45'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={async () => {
                setManualPlate(sample);
                setLookupLoading(true);
                try {
                  setLookupResult(await onPatrolLookup(null, sample));
                } finally {
                  setLookupLoading(false);
                }
              }}
              className="rounded-lg border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-slate-300 hover:border-emerald-500/50 hover:text-white"
            >
              {sample}
            </button>
          ))}
        </div>

        {capturePreview && (
          <img
            src={capturePreview}
            alt="Ảnh biển số vừa chụp từ điện thoại"
            className="max-h-40 w-full rounded-xl border border-slate-800 object-cover"
          />
        )}

        {lookupLoading && (
          <p className="text-center text-xs text-emerald-300">
            Đang gửi ảnh tới AI Service đọc biển số...
          </p>
        )}

        {lookupResult && (
          <div className="rounded-xl border border-slate-700 bg-slate-950 p-3.5 text-sm">
            {lookupResult.active_session ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-lg font-bold text-white">
                    {lookupResult.active_session.plate_display}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    ĐANG ĐỖ HỢP LỆ
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  Phương tiện:{' '}
                  <strong>
                    {lookupResult.active_session.vehicle_type === 'MOTORBIKE'
                      ? 'Xe máy (Biển 2 dòng)'
                      : 'Ô tô (Biển 1 dòng)'}
                  </strong>
                </p>
                <p className="text-xs text-slate-300">
                  Giờ vào:{' '}
                  {new Date(
                    lookupResult.active_session.entry_at,
                  ).toLocaleString('vi-VN')}
                </p>
                <p className="text-xs text-slate-400">
                  Loại vé:{' '}
                  <strong>
                    {lookupResult.is_monthly_pass ? 'Vé tháng ưu tiên' : 'Vé lượt'}
                  </strong>
                </p>
              </div>
            ) : (
              <div className="text-xs text-amber-300">
                {lookupResult.note ||
                  `Không tìm thấy phiên PARKED nào khớp với "${
                    lookupResult.plate_normalized || 'ảnh vừa chụp'
                  }".`}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Khối 2: Danh Sách Sự Cố Hiện Trường Cần Bảo Vệ Xử Lý (Kịch bản 6) */}
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            2. Sự Cố Cần Xử Lý Tại Hiện Trường ({openIncidents.length})
          </h3>
          <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold text-rose-300">
            Real-time
          </span>
        </div>

        {openIncidents.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            Tuyệt vời! Hiện không có sự cố nào đang mở trong bãi xe.
          </p>
        ) : (
          openIncidents.map((inc) => (
            <article
              key={inc.id}
              className="space-y-3 rounded-xl border border-amber-500/30 bg-slate-950/90 p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                    {inc.incident_type}
                  </span>
                  <h4 className="mt-1.5 text-sm font-semibold text-white">
                    {inc.title}
                  </h4>
                  {inc.description && (
                    <p className="mt-0.5 text-xs text-slate-400">
                      {inc.description}
                    </p>
                  )}
                </div>
              </div>

              {resolveMediaUrl(inc.evidence_url) && (
                <img
                  src={resolveMediaUrl(inc.evidence_url)!}
                  alt={inc.title}
                  className="h-32 w-full rounded-lg border border-slate-800 object-cover"
                />
              )}

              <button
                type="button"
                onClick={() => setResolvingInc(inc)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                6. Chụp Ảnh Hiện Trường & Đóng Sự Cố
              </button>
            </article>
          ))
        )}
      </section>

      {/* Dialog Chụp Ảnh Hiện Trường Đóng Sự Cố (POST /incidents/:id/resolve) */}
      <ModalDialog
        open={Boolean(resolvingInc)}
        title="Xác Nhận Đóng Sự Cố Hiện Trường"
        onClose={() => setResolvingInc(null)}
      >
        {resolvingInc && (
          <form onSubmit={handleResolveSubmit} className="space-y-4">
            <p className="text-xs text-slate-300">
              Sự cố: <strong>{resolvingInc.title}</strong>
            </p>

            <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-500/50 bg-emerald-950/30 px-4 py-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/50">
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Chụp Ảnh Hiện Trường Đã Khắc Phục</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setResolveFile(f);
                  setResolvePreview(f ? URL.createObjectURL(f) : null);
                }}
                className="sr-only"
              />
            </label>

            {resolvePreview && (
              <img
                src={resolvePreview}
                alt="Ảnh hiện trường sau khắc phục"
                className="h-36 w-full rounded-xl border border-emerald-500/40 object-cover"
              />
            )}

            <div>
              <label
                htmlFor="resolve-note-input"
                className="mb-1 block text-xs text-slate-400"
              >
                Ghi chú kết quả xử lý:
              </label>
              <textarea
                id="resolve-note-input"
                rows={2}
                required
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolvingInc(null)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs text-slate-300"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={submittingResolve}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {submittingResolve ? 'Đang gửi...' : 'Xác Nhận Đóng Sự Cố'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
