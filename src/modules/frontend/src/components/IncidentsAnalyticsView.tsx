'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Database,
  Download,
  Lock,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API_BASE_URL, resolveMediaUrl } from '@/lib/api-client';
import {
  AnalyticsOverview,
  OperationalIncident,
  TrafficAnalytics,
  UserRole,
} from '@/lib/types';

interface IncidentsAnalyticsViewProps {
  overview: AnalyticsOverview;
  traffic: TrafficAnalytics;
  incidents: OperationalIncident[];
  token: string | null;
  userRole: UserRole;
  onQuickResolveIncident: (incidentId: string, note: string) => Promise<void>;
  onSimulateCameraOffline: () => void;
}

export function IncidentsAnalyticsView({
  overview,
  traffic,
  incidents,
  token,
  userRole,
  onQuickResolveIncident,
  onSimulateCameraOffline,
}: IncidentsAnalyticsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');

  const visibleIncidents = incidents.filter((inc) => {
    if (statusFilter === 'ALL') return true;
    return inc.status === statusFilter;
  });

  const handleExportRetrainZip = () => {
    const url = token
      ? `${API_BASE_URL}/ocr-feedback/export?token=${encodeURIComponent(token)}`
      : `${API_BASE_URL}/ocr-feedback/export`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      {/* 4 Thẻ KPI Tổng Quan */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">XE ĐANG ĐỖ TRONG BÃI</span>
            <Car className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-white">{overview.parked_count}</p>
          <p className="mt-1 text-xs text-slate-400">
            Vào hôm nay: {overview.entries_today} • Đã ra: {overview.exits_today}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">DOANH THU HÔM NAY</span>
            <TrendingUp className="h-4 w-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-emerald-400">
            {overview.revenue_today.toLocaleString('vi-VN')} đ
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Tự động đối chiếu vé tháng & biểu phí
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">SỰ CỐ ĐANG MỞ</span>
            <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-amber-300">
            {overview.open_incidents}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Camera trực tuyến: {overview.online_cameras}/{overview.total_cameras}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">MẪU SỬA TAY (HITL RETRAIN)</span>
            <Database className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-bold text-white">
            {overview.ocr_feedback_total}
          </p>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-slate-400">
              Chờ xuất: {overview.ocr_feedback_pending_export}
            </span>
            {userRole === 'ADMIN' ? (
              <button
                type="button"
                onClick={handleExportRetrainZip}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Xuất ZIP Colab
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-slate-400">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Chỉ ADMIN
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2 Biểu Đồ Recharts: Lưu Lượng Theo Giờ & Doanh Thu Theo Ngày */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Lưu Lượng Xe Vào Theo Khung Giờ Cao Điểm
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={traffic.hourly_entries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="hour_of_day"
                  stroke="#94a3b8"
                  tickFormatter={(h) => `${h}h`}
                />
                <YAxis stroke="#94a3b8" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                  }}
                />
                <Bar
                  dataKey="entries_count"
                  name="Lượt xe vào"
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <h2 className="mb-4 text-base font-semibold text-white">
            Doanh Thu Bãi Xe Theo Ngày (VNĐ)
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={traffic.daily_revenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="day" stroke="#94a3b8" />
                <YAxis
                  stroke="#94a3b8"
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.75rem',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Doanh thu (đ)"
                  stroke="#38bdf8"
                  fill="#38bdf8"
                  fillOpacity={0.2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Quản Lý Sự Cố Vận Hành */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Nhật Ký Sự Cố Vận Hành ({visibleIncidents.length})
            </h2>
            <p className="text-xs text-slate-400">
              Gồm PLATE_MISMATCH, MISPARKED, OVERSTAY và CAMERA_OFFLINE (&gt; 90s mất heartbeat)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSimulateCameraOffline}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              5. Giả lập Mất kết nối Camera (&gt;90s)
            </button>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Lọc trạng thái sự cố"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200"
            >
              <option value="ALL">Tất cả sự cố</option>
              <option value="OPEN">Đang mở (OPEN)</option>
              <option value="RESOLVED">Đã đóng (RESOLVED)</option>
            </select>
          </div>
        </div>

        <div className="space-y-3">
          {visibleIncidents.map((inc) => (
            <article
              key={inc.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 md:flex-row md:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                      inc.status === 'OPEN'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {inc.status}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                    {inc.incident_type}
                  </span>
                  <span className="text-xs text-slate-400">
                    {new Date(inc.created_at).toLocaleString('vi-VN')}
                  </span>
                </div>
                <h3 className="font-semibold text-white">{inc.title}</h3>
                {inc.description && (
                  <p className="text-xs text-slate-400">{inc.description}</p>
                )}
                {inc.resolution_note && (
                  <p className="text-xs text-emerald-300">
                    ✓ Xử lý: {inc.resolution_note}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {resolveMediaUrl(inc.evidence_url) && (
                  <img
                    src={resolveMediaUrl(inc.evidence_url)!}
                    alt={`Ảnh bằng chứng ${inc.title}`}
                    className="h-16 w-28 rounded-lg border border-slate-800 object-cover"
                  />
                )}
                {resolveMediaUrl(inc.resolution_url) && (
                  <img
                    src={resolveMediaUrl(inc.resolution_url)!}
                    alt="Ảnh xác nhận sau xử lý"
                    className="h-16 w-28 rounded-lg border border-emerald-500/40 object-cover"
                  />
                )}
                {inc.status === 'OPEN' && (
                  <button
                    type="button"
                    onClick={() =>
                      onQuickResolveIncident(
                        inc.id,
                        'Nhân viên trực bàn xác nhận đã xử lý sự cố',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Đóng sự cố
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
