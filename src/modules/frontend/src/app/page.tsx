'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Camera,
  KeyRound,
  Lock,
  LogOut,
  Map,
  Radio,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { GateConsoleView } from '@/components/GateConsoleView';
import { IncidentsAnalyticsView } from '@/components/IncidentsAnalyticsView';
import {
  MobilePatrolPwaView,
  PatrolLookupResult,
} from '@/components/MobilePatrolPwaView';
import { ParkingMapPolygonView } from '@/components/ParkingMapPolygonView';
import { apiFetch } from '@/lib/api-client';
import {
  makePlateBadgeSvg,
  SEED_CAMERAS,
  SEED_INCIDENTS,
  SEED_OVERVIEW,
  SEED_SESSIONS,
  SEED_SLOTS,
  SEED_TRAFFIC,
  SEED_USERS,
  SEED_ZONES,
} from '@/lib/demo-data';
import { connectRealtimeSocket } from '@/lib/socket-client';
import {
  AnalyticsOverview,
  CameraInfo,
  GateExitAlert,
  OperationalIncident,
  ParkingSession,
  ParkingSlot,
  ParkingZone,
  SlotStatus,
  TrafficAnalytics,
  UserProfile,
  UserRole,
} from '@/lib/types';

type ActiveSection = 'gate' | 'map' | 'analytics' | 'patrol';

const ALLOWED_SECTIONS_BY_ROLE: Record<UserRole, ActiveSection[]> = {
  ADMIN: ['gate', 'map', 'analytics', 'patrol'],
  OPERATOR: ['gate', 'map', 'analytics', 'patrol'],
  GUARD: ['patrol', 'map'],
};

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  ADMIN: 'Toàn quyền: Trực cổng, Mở Barrier, Vẽ Polygon ô đỗ, Báo cáo doanh thu & Xuất ZIP Retrain',
  OPERATOR: 'Vận hành cổng: Trực cổng, Mở Barrier, Sửa biển số, Xem sơ đồ & Báo cáo ca (Khóa vẽ Polygon & Xuất ZIP)',
  GUARD: 'Bảo vệ hiện trường: Chỉ mở Mobile PWA chụp biển số tra cứu, đóng sự cố & xem sơ đồ ô đỗ (Khóa điều khiển cổng & doanh thu)',
};

export default function SmartParkingDashboardPage() {
  const [authReady, setAuthReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeSection, setActiveSection] = useState<ActiveSection>('gate');

  const [backendLive, setBackendLive] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const [cameras, setCameras] = useState<CameraInfo[]>(SEED_CAMERAS);
  const [zones, setZones] = useState<ParkingZone[]>(SEED_ZONES);
  const [selectedZoneId, setSelectedZoneId] = useState<string>(SEED_ZONES[0].id);
  const [slots, setSlots] = useState<ParkingSlot[]>(SEED_SLOTS);
  const [sessions, setSessions] = useState<ParkingSession[]>(SEED_SESSIONS);
  const [incidents, setIncidents] = useState<OperationalIncident[]>(SEED_INCIDENTS);
  const [overview, setOverview] = useState<AnalyticsOverview>(SEED_OVERVIEW);
  const [traffic, setTraffic] = useState<TrafficAnalytics>(SEED_TRAFFIC);

  const [latestEntry, setLatestEntry] = useState<ParkingSession | null>(
    SEED_SESSIONS[0],
  );
  const [latestExitAlert, setLatestExitAlert] = useState<GateExitAlert | null>(
    null,
  );
  const [barrierOpenNotice, setBarrierOpenNotice] = useState<string | null>(null);

  const [loginUser, setLoginUser] = useState('admin');
  const [loginPass, setLoginPass] = useState('Password@123');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Khôi phục phiên đăng nhập đã lưu (nếu có) và kiểm tra quyền truy cập tab
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get('tab') as ActiveSection | null;

    const savedToken = window.localStorage.getItem('alpr_jwt');
    const savedUserRaw = window.localStorage.getItem('alpr_user');
    if (savedToken && savedUserRaw) {
      try {
        const parsedUser: UserProfile = JSON.parse(savedUserRaw);
        const allowed = ALLOWED_SECTIONS_BY_ROLE[parsedUser.role] || ['patrol'];
        setToken(savedToken);
        setUser(parsedUser);
        if (requestedTab && allowed.includes(requestedTab)) {
          setActiveSection(requestedTab);
        } else {
          setActiveSection(allowed[0]);
        }
      } catch {
        window.localStorage.removeItem('alpr_jwt');
        window.localStorage.removeItem('alpr_user');
      }
    }
    setAuthReady(true);
  }, []);

  // Kiểm tra trạng thái Backend (:4000) và đồng bộ dữ liệu theo đúng quyền RBAC của tài khoản
  const syncFromLiveBackend = useCallback(
    async (jwt: string | null, currentUser: UserProfile | null) => {
      try {
        await apiFetch('/health');
        setBackendLive(true);
      } catch {
        setBackendLive(false);
        return;
      }

      if (!jwt || !currentUser || jwt.startsWith('demo-jwt-')) return;

      try {
        const [camsRes, zonesRes, incRes] = await Promise.all([
          apiFetch<CameraInfo[]>('/cameras', { token: jwt }),
          apiFetch<ParkingZone[]>('/zones', { token: jwt }),
          apiFetch<OperationalIncident[]>('/incidents?limit=30', { token: jwt }),
        ]);
        if (camsRes?.length) setCameras(camsRes);
        if (zonesRes?.length) {
          setZones(zonesRes);
          const firstZoneId = zonesRes[0].id;
          setSelectedZoneId(firstZoneId);
          const zSlots = await apiFetch<{ slots: ParkingSlot[] }>(
            `/zones/${firstZoneId}/slots`,
            { token: jwt },
          );
          if (zSlots?.slots) setSlots(zSlots.slots);
        }
        if (Array.isArray(incRes)) setIncidents(incRes);

        // Chỉ ADMIN và OPERATOR mới có quyền tải dữ liệu bàn trực cổng và doanh thu tài chính
        if (currentUser.role === 'ADMIN' || currentUser.role === 'OPERATOR') {
          const [sessRes, ovRes, trRes] = await Promise.all([
            apiFetch<ParkingSession[]>('/sessions?limit=30', { token: jwt }),
            apiFetch<AnalyticsOverview>('/analytics/overview', { token: jwt }),
            apiFetch<TrafficAnalytics>('/analytics/traffic?days=7', { token: jwt }),
          ]);
          if (Array.isArray(sessRes)) {
            setSessions(sessRes);
            if (sessRes[0]) setLatestEntry(sessRes[0]);
          }
          if (ovRes) setOverview(ovRes);
          if (trRes) setTraffic(trRes);
        }
      } catch {
        // Nếu JWT hết hạn hoặc không hợp lệ trên Backend thật -> Buộc đăng nhập lại
        setToken(null);
        setUser(null);
        window.localStorage.removeItem('alpr_jwt');
        window.localStorage.removeItem('alpr_user');
      }
    },
    [],
  );

  useEffect(() => {
    syncFromLiveBackend(token, user);
  }, [token, user, syncFromLiveBackend]);

  // Chỉ kết nối Socket.IO SAU KHI ĐÃ ĐĂNG NHẬP và giới hạn room theo đúng vai trò (GUARD không vào gate:*)
  useEffect(() => {
    if (!token || !user) {
      setSocketConnected(false);
      return;
    }

    const canAccessGate = user.role === 'ADMIN' || user.role === 'OPERATOR';
    const rooms = [
      ...(canAccessGate
        ? cameras
            .filter((c) => c.camera_type === 'ENTRY' || c.camera_type === 'EXIT')
            .map((c) => `gate:${c.id}`)
        : []),
      ...zones.map((z) => `zone:${z.id}`),
      'ops:alerts',
    ];

    const socket = connectRealtimeSocket(
      rooms,
      {
        onConnectChange: (connected) => setSocketConnected(connected),
        onGateEntry: (ev) => {
          if (!canAccessGate) return;
          const newSession: ParkingSession = {
            id: ev.session_id,
            zone_id: selectedZoneId,
            vehicle_type: ev.vehicle_type,
            plate_raw: ev.plate_display,
            plate_display: ev.plate_display,
            plate_normalized: ev.plate_normalized,
            plate_layout: ev.plate_layout,
            entry_camera_id: ev.camera_id,
            exit_camera_id: null,
            entry_at: ev.entry_at,
            exit_at: null,
            entry_ocr_conf: ev.ocr_conf,
            exit_ocr_conf: null,
            is_monthly_pass: ev.is_monthly_pass,
            is_manual_corrected: false,
            fee_amount: 0,
            status: 'PARKED',
            entry_panorama_url: ev.entry_panorama_url,
            entry_crop_url: ev.entry_crop_url,
            exit_panorama_url: null,
            exit_crop_url: null,
          };
          setLatestEntry(newSession);
          setSessions((prev) => [
            newSession,
            ...prev.filter((s) => s.id !== newSession.id),
          ]);
        },
        onGateExit: (ev: GateExitAlert) => {
          if (!canAccessGate) return;
          setLatestExitAlert(ev);
          if (ev.match_type === 'EXACT' && ev.session_id) {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === ev.session_id
                  ? {
                      ...s,
                      status: 'COMPLETED',
                      fee_amount: ev.fee_amount ?? s.fee_amount,
                      exit_at: new Date().toISOString(),
                    }
                  : s,
              ),
            );
            setBarrierOpenNotice(
              `Barrier cổng ra đã tự động mở cho xe ${ev.detected_plate_display} (${(
                ev.fee_amount || 0
              ).toLocaleString('vi-VN')} đ)`,
            );
          }
        },
        onGateSessionUpdated: (ev) => {
          if (!canAccessGate) return;
          setSessions((prev) =>
            prev.map((s) =>
              s.id === ev.session_id
                ? {
                    ...s,
                    plate_display: ev.plate_display,
                    fee_amount: ev.fee_amount,
                    status: ev.status,
                  }
                : s,
            ),
          );
          if (ev.barrier_open) {
            setBarrierOpenNotice(
              `Đã chốt phiên và mở Barrier cho xe ${ev.plate_display} (${Number(
                ev.fee_amount || 0,
              ).toLocaleString('vi-VN')} đ)`,
            );
          }
        },
        onZoneSlotsUpdated: (ev) => {
          setSlots((prev) =>
            prev.map((slot) => {
              if (slot.zone_id !== ev.zone_id) return slot;
              const found = ev.slots?.find(
                (u: any) => u.slot_code === slot.slot_code,
              );
              return found
                ? {
                    ...slot,
                    status: found.status,
                    overlap_ratio: found.overlap_ratio,
                  }
                : slot;
            }),
          );
        },
        onIncidentCreated: (inc) => {
          setIncidents((prev) => [inc, ...prev.filter((i) => i.id !== inc.id)]);
          setOverview((prev) => ({
            ...prev,
            open_incidents: prev.open_incidents + 1,
          }));
        },
        onIncidentResolved: (ev) => {
          setIncidents((prev) =>
            prev.map((i) =>
              i.id === ev.id
                ? {
                    ...i,
                    status: ev.status,
                    resolution_note: ev.resolution_note || i.resolution_note,
                    resolution_url: ev.resolution_url || i.resolution_url,
                    resolved_at: ev.resolved_at,
                  }
                : i,
            ),
          );
          setOverview((prev) => ({
            ...prev,
            open_incidents: Math.max(0, prev.open_incidents - 1),
          }));
        },
        onCameraStatusChanged: (ev) => {
          setCameras((prev) =>
            prev.map((c) =>
              c.id === ev.camera_id
                ? {
                    ...c,
                    status: ev.status,
                    last_heartbeat_at: ev.last_heartbeat_at,
                  }
                : c,
            ),
          );
        },
      },
      token,
    );

    return () => {
      socket.disconnect();
    };
  }, [token, user, cameras.length, zones.length, selectedZoneId]);

  const applyAuthenticatedSession = (newToken: string, profile: UserProfile) => {
    const allowed = ALLOWED_SECTIONS_BY_ROLE[profile.role] || ['patrol'];
    setToken(newToken);
    setUser(profile);
    setActiveSection((prev) => (allowed.includes(prev) ? prev : allowed[0]));
    window.localStorage.setItem('alpr_jwt', newToken);
    window.localStorage.setItem('alpr_user', JSON.stringify(profile));
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setBarrierOpenNotice(null);
    setLoginError(null);
    window.localStorage.removeItem('alpr_jwt');
    window.localStorage.removeItem('alpr_user');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    const trimmedUser = loginUser.trim();

    try {
      const data = await apiFetch<{ access_token: string; user: UserProfile }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username: trimmedUser, password: loginPass }),
        },
      );
      setBackendLive(true);
      applyAuthenticatedSession(data.access_token, data.user);
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isNetworkOffline =
        err instanceof TypeError ||
        msg.toLowerCase().includes('failed to fetch') ||
        msg.toLowerCase().includes('networkerror') ||
        msg.toLowerCase().includes('load failed');

      if (isNetworkOffline) {
        const matchedDemo = SEED_USERS.find(
          (u) =>
            u.username.toLowerCase() === trimmedUser.toLowerCase() &&
            u.demo_password === loginPass,
        );
        if (!matchedDemo) {
          setLoginError(
            'Sai tên đăng nhập hoặc mật khẩu. Chỉ chấp nhận admin, operator01 hoặc guard01 với mật khẩu Password@123.',
          );
          setLoggingIn(false);
          return;
        }
        const { demo_password: _ignored, ...profile } = matchedDemo;
        const demoToken = `demo-jwt-${profile.role.toLowerCase()}-${Date.now()}`;
        setBackendLive(false);
        applyAuthenticatedSession(demoToken, profile);
        setLoggingIn(false);
        return;
      }

      setLoginError(msg || 'Tên đăng nhập hoặc mật khẩu không chính xác.');
    } finally {
      setLoggingIn(false);
    }
  };

  const assertRoleAllowed = (allowedRoles: UserRole[]): boolean => {
    if (!token || !user) return false;
    return allowedRoles.includes(user.role);
  };

  const handleManualCorrectPlate = async (
    sessionId: string,
    correctedPlate: string,
    stage: 'ENTRY' | 'EXIT',
  ) => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;

    if (backendLive && token && !token.startsWith('demo-jwt-')) {
      const res = await apiFetch<{ session: ParkingSession }>(
        `/sessions/${sessionId}/correct-plate`,
        {
          method: 'PATCH',
          token,
          body: JSON.stringify({
            corrected_plate: correctedPlate,
            capture_stage: stage,
          }),
        },
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? res.session : s)),
      );
      if (latestEntry?.id === sessionId) setLatestEntry(res.session);
      return;
    }

    const norm = correctedPlate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              plate_display: correctedPlate.toUpperCase(),
              plate_normalized: norm,
              is_manual_corrected: true,
            }
          : s,
      ),
    );
    if (latestEntry?.id === sessionId) {
      setLatestEntry((prev) =>
        prev
          ? {
              ...prev,
              plate_display: correctedPlate.toUpperCase(),
              plate_normalized: norm,
              is_manual_corrected: true,
            }
          : null,
      );
    }
    setOverview((prev) => ({
      ...prev,
      ocr_feedback_total: prev.ocr_feedback_total + 1,
      ocr_feedback_pending_export: prev.ocr_feedback_pending_export + 1,
    }));
  };

  const handleConfirmCheckout = async (
    sessionId: string,
    incidentId?: string | null,
  ) => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;

    if (backendLive && token && !token.startsWith('demo-jwt-')) {
      const updated = await apiFetch<ParkingSession>(
        `/sessions/${sessionId}/checkout`,
        {
          method: 'POST',
          token,
          body: JSON.stringify({ incident_id: incidentId || undefined }),
        },
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updated : s)),
      );
      setBarrierOpenNotice(
        `Đã mở Barrier cho xe ${updated.plate_display} — Phí: ${updated.fee_amount.toLocaleString(
          'vi-VN',
        )} đ`,
      );
      return;
    }

    const target = sessions.find((s) => s.id === sessionId);
    const fee = target?.is_monthly_pass
      ? 0
      : target?.vehicle_type === 'MOTORBIKE'
        ? 5000
        : 35000;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              status: 'COMPLETED',
              fee_amount: fee,
              exit_at: new Date().toISOString(),
            }
          : s,
      ),
    );
    if (incidentId) {
      setIncidents((prev) =>
        prev.map((i) =>
          i.id === incidentId
            ? {
                ...i,
                status: 'RESOLVED',
                resolution_note: 'Đã đối chiếu Fuzzy Match và mở cổng tại bàn trực',
                resolved_at: new Date().toISOString(),
              }
            : i,
        ),
      );
    }
    setLatestExitAlert((prev) =>
      prev
        ? {
            ...prev,
            match_type: 'EXACT',
            fee_amount: fee,
            detected_plate_display:
              target?.plate_display || prev.detected_plate_display,
          }
        : null,
    );
    setBarrierOpenNotice(
      `Barrier cổng ra đã mở cho xe ${
        target?.plate_display || ''
      } — Thu phí: ${fee.toLocaleString('vi-VN')} đ`,
    );
  };

  const handleSimulateGateScenario = (
    scenario:
      | 'REGULAR_ENTRY_EXIT'
      | 'MOTORBIKE_2LINE_ENTRY_EXIT'
      | 'MONTHLY_PASS'
      | 'FUZZY_GLARE_EXIT',
  ) => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;

    if (scenario === 'REGULAR_ENTRY_EXIT') {
      const s =
        sessions.find((x) => x.vehicle_type === 'CAR' && !x.is_monthly_pass) ||
        sessions[0];
      setLatestEntry(s);
      setLatestExitAlert({
        camera_id: SEED_CAMERAS[1].id,
        match_type: 'EXACT',
        session_id: s.id,
        incident_id: null,
        detected_plate_display: '30A-123.45',
        detected_plate_normalized: '30A12345',
        exit_ocr_conf: 0.96,
        fee_amount: 35000,
        is_monthly_pass: false,
        entry_at: s.entry_at,
        entry_panorama_url: s.entry_panorama_url,
        entry_crop_url: s.entry_crop_url,
        exit_panorama_url: makePlateBadgeSvg('30A-123.45', 'CAM_EXIT_01 • Ô TÔ RA CỔNG', '1_LINE'),
        exit_crop_url: makePlateBadgeSvg('30A-123.45', 'CROP CỔNG RA (96%)', '1_LINE'),
        fuzzy_candidates: [],
      });
      setBarrierOpenNotice(
        'Kịch bản 1A: Ô tô vé lượt 30A-123.45 khớp 100% — Tính phí 35.000 đ & mở Barrier!',
      );
    } else if (scenario === 'MOTORBIKE_2LINE_ENTRY_EXIT') {
      const moto =
        sessions.find(
          (x) => x.vehicle_type === 'MOTORBIKE' && !x.is_monthly_pass,
        ) || sessions[1];
      setLatestEntry(moto);
      setLatestExitAlert({
        camera_id: SEED_CAMERAS[1].id,
        match_type: 'EXACT',
        session_id: moto.id,
        incident_id: null,
        detected_plate_display: moto.plate_display,
        detected_plate_normalized: moto.plate_normalized,
        exit_ocr_conf: 0.95,
        fee_amount: 5000,
        is_monthly_pass: false,
        entry_at: moto.entry_at,
        entry_panorama_url: moto.entry_panorama_url,
        entry_crop_url: moto.entry_crop_url,
        exit_panorama_url: makePlateBadgeSvg(
          moto.plate_display,
          'CAM_EXIT_01 • XE MÁY RA CỔNG',
          '2_LINE',
        ),
        exit_crop_url: makePlateBadgeSvg(
          moto.plate_display,
          'BIỂN VUÔNG 2 DÒNG (95%)',
          '2_LINE',
        ),
        fuzzy_candidates: [],
      });
      setBarrierOpenNotice(
        `Kịch bản 1B: Xe máy biển 2 dòng ${moto.plate_display} khớp 100% — Tính phí lượt 5.000 đ & mở Barrier!`,
      );
    } else if (scenario === 'MONTHLY_PASS') {
      const mp = sessions.find((x) => x.is_monthly_pass) || sessions[1];
      setLatestEntry(mp);
      setLatestExitAlert({
        camera_id: SEED_CAMERAS[1].id,
        match_type: 'EXACT',
        session_id: mp.id,
        incident_id: null,
        detected_plate_display: mp.plate_display,
        detected_plate_normalized: mp.plate_normalized,
        exit_ocr_conf: 0.99,
        fee_amount: 0,
        is_monthly_pass: true,
        entry_at: mp.entry_at,
        entry_panorama_url: mp.entry_panorama_url,
        entry_crop_url: mp.entry_crop_url,
        exit_panorama_url: makePlateBadgeSvg(mp.plate_display, 'VÉ THÁNG ƯU TIÊN • RA'),
        exit_crop_url: makePlateBadgeSvg(mp.plate_display, 'MIỄN PHÍ 0Đ'),
        fuzzy_candidates: [],
      });
      setBarrierOpenNotice(
        `Kịch bản 2: Xe vé tháng ${mp.plate_display} còn hạn — Phí = 0 đ & tự động mở Barrier!`,
      );
    } else {
      const target = sessions.find((s) => s.status === 'PARKED') || sessions[0];
      const incId = `inc-fuzzy-${Date.now()}`;
      setLatestExitAlert({
        camera_id: SEED_CAMERAS[1].id,
        match_type: 'FUZZY',
        session_id: null,
        incident_id: incId,
        detected_plate_display: '30A-123.48',
        detected_plate_normalized: '30A12348',
        exit_ocr_conf: 0.71,
        fee_amount: null,
        is_monthly_pass: null,
        entry_at: null,
        entry_panorama_url: null,
        entry_crop_url: null,
        exit_panorama_url: makePlateBadgeSvg('30A-123.48', 'LÓA ĐÈN PHA • LỆCH 1 KÝ TỰ'),
        exit_crop_url: makePlateBadgeSvg('30A-123.48', 'OCR 71% (LỆCH 5 -> 8)'),
        fuzzy_candidates: [
          {
            session_id: target.id,
            plate_display: target.plate_display,
            plate_normalized: target.plate_normalized,
            similarity_score: 0.82,
            entry_at: target.entry_at,
            entry_panorama_url: target.entry_panorama_url,
            entry_crop_url: target.entry_crop_url,
          },
        ],
      });
      setIncidents((prev) => [
        {
          id: incId,
          incident_type: 'PLATE_MISMATCH',
          severity: 'HIGH',
          status: 'OPEN',
          zone_id: selectedZoneId,
          camera_id: SEED_CAMERAS[1].id,
          session_id: null,
          title: 'Biển số ra bị lóa đèn lệch 1 ký tự: 30A-123.48',
          description:
            'pg_trgm gợi ý phiên PARKED 30A-123.45 (độ tương đồng 82%). Chờ nhân viên xác nhận.',
          evidence_url: makePlateBadgeSvg('30A-123.48', 'PLATE_MISMATCH'),
          resolution_url: null,
          resolution_note: null,
          created_at: new Date().toISOString(),
          resolved_at: null,
        },
        ...prev,
      ]);
      setBarrierOpenNotice(null);
    }
  };

  const handleToggleSlotStatus = (slotCode: string, nextStatus: SlotStatus) => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;
    setSlots((prev) =>
      prev.map((s) =>
        s.slot_code === slotCode
          ? {
              ...s,
              status: nextStatus,
              overlap_ratio:
                nextStatus === 'EMPTY'
                  ? 0
                  : nextStatus === 'MISPARKED'
                    ? 0.41
                    : 0.85,
            }
          : s,
      ),
    );
  };

  const handleSaveNewPolygonSlot = async (
    slotCode: string,
    polygonCoords: number[][],
    vehicleType: 'CAR' | 'MOTORBIKE' = 'CAR',
  ) => {
    if (!assertRoleAllowed(['ADMIN'])) return;
    const activeOverviewCam =
      cameras.find(
        (c) => c.camera_type === 'OVERVIEW' && c.zone_id === selectedZoneId,
      ) || SEED_CAMERAS[2];

    if (backendLive && token && !token.startsWith('demo-jwt-')) {
      await apiFetch(`/cameras/${activeOverviewCam.id}/slots-polygons`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          slots: [
            {
              slot_code: slotCode,
              vehicle_type: vehicleType,
              polygon_coords: polygonCoords,
            },
          ],
        }),
      });
    }
    setSlots((prev) => {
      const exists = prev.some((s) => s.slot_code === slotCode);
      if (exists) {
        return prev.map((s) =>
          s.slot_code === slotCode
            ? { ...s, vehicle_type: vehicleType, polygon_coords: polygonCoords }
            : s,
        );
      }
      return [
        ...prev,
        {
          id: `slot-${Date.now()}`,
          zone_id: selectedZoneId,
          camera_id: activeOverviewCam.id,
          slot_code: slotCode,
          vehicle_type: vehicleType,
          polygon_coords: polygonCoords,
          status: 'EMPTY',
          overlap_ratio: 0,
        },
      ];
    });
  };

  const handleSimulateMisparked = () => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;
    const activeZone = zones.find((z) => z.id === selectedZoneId);
    const isMoto = activeZone?.vehicle_type === 'MOTORBIKE';
    const pair = isMoto ? ['M-09', 'M-10'] : ['A-08', 'A-09'];
    const camId = isMoto ? SEED_CAMERAS[3].id : SEED_CAMERAS[2].id;

    setSlots((prev) =>
      prev.map((s) =>
        pair.includes(s.slot_code)
          ? { ...s, status: 'MISPARKED', overlap_ratio: 0.38 }
          : s,
      ),
    );
    setIncidents((prev) => [
      {
        id: `inc-mispark-${Date.now()}`,
        incident_type: 'MISPARKED',
        severity: 'MEDIUM',
        status: 'OPEN',
        zone_id: selectedZoneId,
        camera_id: camId,
        slot_code: pair[0],
        session_id: null,
        title: isMoto
          ? `Xe máy dựng chắn ngang khoang ${pair[0]} và ${pair[1]}`
          : `Ô tô đỗ đè vạch giữa ô ${pair[0]} và ${pair[1]}`,
        description: `Phát hiện trên camera toàn cảnh: 1 ${
          isMoto ? 'xe máy' : 'ô tô'
        } chiếm 38% diện tích cả 2 vị trí ${pair[0]} & ${pair[1]} quá 3 giây.`,
        evidence_url: makePlateBadgeSvg(
          `${pair[0]} / ${pair[1]}`,
          isMoto ? 'NHÀ XE MÁY • MISPARKED' : 'MISPARKED POLYGON',
        ),
        resolution_url: null,
        resolution_note: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      },
      ...prev,
    ]);
  };

  const handleSimulateCameraOffline = () => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR'])) return;
    setCameras((prev) =>
      prev.map((c, idx) =>
        idx === 1 ? { ...c, status: 'OFFLINE', fps: 0 } : c,
      ),
    );
    setIncidents((prev) => [
      {
        id: `inc-cam-${Date.now()}`,
        incident_type: 'CAMERA_OFFLINE',
        severity: 'CRITICAL',
        status: 'OPEN',
        zone_id: SEED_ZONES[0].id,
        camera_id: SEED_CAMERAS[1].id,
        session_id: null,
        title: 'Mất kết nối luồng camera CAM_EXIT_01 (> 90 giây)',
        description:
          'Worker đọc RTSP không gửi tín hiệu heartbeat quá 90 giây. Đang tự động thử kết nối lại.',
        evidence_url: null,
        resolution_url: null,
        resolution_note: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      },
      ...prev,
    ]);
  };

  const handlePatrolLookup = async (
    file: File | null,
    manualPlate: string,
  ): Promise<PatrolLookupResult> => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR', 'GUARD'])) {
      return {
        recognized: false,
        plate_normalized: null,
        active_session: null,
        is_monthly_pass: false,
      };
    }

    if (backendLive && token && !token.startsWith('demo-jwt-')) {
      const form = new FormData();
      if (file) form.append('image', file);
      if (manualPlate) form.append('plate', manualPlate);
      const res = await apiFetch<any>('/patrol/lookup-plate', {
        method: 'POST',
        token,
        body: form,
      });
      return {
        recognized: Boolean(res.recognized),
        plate_normalized: res.plate_normalized,
        active_session: res.active_session,
        is_monthly_pass: Boolean(res.monthly_pass),
      };
    }

    const q = (manualPlate || '30A12345').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const found =
      sessions.find(
        (s) => s.status === 'PARKED' && s.plate_normalized.includes(q),
      ) || (file ? sessions[0] : null);
    return {
      recognized: Boolean(found),
      plate_normalized: found?.plate_normalized || q,
      active_session: found,
      is_monthly_pass: Boolean(found?.is_monthly_pass),
    };
  };

  const handleResolveIncident = async (
    incidentId: string,
    note: string,
    photoFile: File | null = null,
  ) => {
    if (!assertRoleAllowed(['ADMIN', 'OPERATOR', 'GUARD'])) return;

    if (backendLive && token && !token.startsWith('demo-jwt-')) {
      const form = new FormData();
      form.append('resolution_note', note);
      if (photoFile) form.append('image', photoFile);
      const updated = await apiFetch<OperationalIncident>(
        `/incidents/${incidentId}/resolve`,
        {
          method: 'POST',
          token,
          body: form,
        },
      );
      setIncidents((prev) =>
        prev.map((i) => (i.id === incidentId ? updated : i)),
      );
      return;
    }

    const localPhotoUrl = photoFile
      ? URL.createObjectURL(photoFile)
      : makePlateBadgeSvg('ĐÃ XỬ LÝ', 'ẢNH XÁC NHẬN HIỆN TRƯỜNG');
    setIncidents((prev) =>
      prev.map((i) =>
        i.id === incidentId
          ? {
              ...i,
              status: 'RESOLVED',
              resolution_note: note,
              resolution_url: localPhotoUrl,
              resolved_at: new Date().toISOString(),
            }
          : i,
      ),
    );
    setOverview((prev) => ({
      ...prev,
      open_incidents: Math.max(0, prev.open_incidents - 1),
    }));
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        Đang kiểm tra phiên xác thực...
      </div>
    );
  }

  // CỔNG XÁC THỰC BẮT BUỘC (AUTH GATE): Chưa đăng nhập tuyệt đối không được xem hay điều khiển hệ thống
  if (!token || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
        <div className="w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900/95 p-6 shadow-2xl sm:p-8">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/40">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white sm:text-xl">
                Smart Parking ALPR & Giám Sát Vận Hành
              </h1>
              <p className="text-xs text-slate-400">
                Yêu cầu đăng nhập xác thực phân quyền (RBAC) trước khi điều khiển hệ thống
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/90 px-3.5 py-2 text-xs">
            <Radio
              className={`h-3.5 w-3.5 shrink-0 ${
                backendLive ? 'text-emerald-400' : 'text-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className={backendLive ? 'text-emerald-300' : 'text-amber-200'}>
              {backendLive
                ? 'Đã kết nối Live Backend API (:4000) — Xác thực JWT & PostgreSQL thật'
                : 'Backend (:4000) đang tắt — Xác thực qua tài khoản Seed cục bộ (init.sql)'}
            </span>
          </div>

          {/* Chọn nhanh 3 vai trò để kiểm thử sự khác biệt quyền hạn */}
          <div className="mt-5 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Chọn nhanh tài khoản theo vai trò (Mật khẩu: Password@123)
            </p>
            <div className="grid grid-cols-1 gap-2">
              {SEED_USERS.map((u) => {
                const selected = loginUser.toLowerCase() === u.username.toLowerCase();
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setLoginUser(u.username);
                      setLoginPass(u.demo_password);
                      setLoginError(null);
                    }}
                    className={`flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition ${
                      selected
                        ? 'border-emerald-400 bg-emerald-500/15 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-mono text-sm font-bold">
                        {u.username}{' '}
                        <span className="font-sans text-xs font-normal text-slate-300">
                          — {u.full_name}
                        </span>
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                        {u.role}
                      </span>
                    </div>
                    <span className="mt-1 text-[11px] text-slate-400">
                      {ROLE_DESCRIPTIONS[u.role]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleLogin} className="mt-5 space-y-4">
            {loginError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-950/50 p-3 text-xs font-medium text-rose-200"
              >
                {loginError}
              </div>
            )}

            <div>
              <label
                htmlFor="gate-login-username"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Tên đăng nhập
              </label>
              <input
                id="gate-login-username"
                type="text"
                autoComplete="username"
                required
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="gate-login-password"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Mật khẩu
              </label>
              <input
                id="gate-login-password"
                type="password"
                autoComplete="current-password"
                required
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>
                {loggingIn ? 'Đang xác thực...' : 'Đăng Nhập Vào Hệ Thống'}
              </span>
            </button>
          </form>
        </div>
      </main>
    );
  }

  const allowedSections = ALLOWED_SECTIONS_BY_ROLE[user.role];
  const allNavItems: Array<{
    key: ActiveSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'gate', label: 'Trực Cổng ALPR', icon: Activity },
    { key: 'map', label: 'Sơ Đồ Bãi & Polygon', icon: Map },
    {
      key: 'analytics',
      label: 'Sự Cố & Báo Cáo',
      icon: BarChart3,
      badge: incidents.filter((i) => i.status === 'OPEN').length,
    },
    {
      key: 'patrol',
      label: 'Bảo Vệ (PWA)',
      icon: Smartphone,
      badge: incidents.filter((i) => i.status === 'OPEN').length,
    },
  ];
  const visibleNavItems = allNavItems.filter((item) =>
    allowedSections.includes(item.key),
  );
  const effectiveSection = allowedSections.includes(activeSection)
    ? activeSection
    : allowedSections[0];

  return (
    <div className="min-h-screen pb-24 md:pb-10">
      {/* Header Giám Sát Trung Tâm & Thanh Trạng Thái Camera */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/40">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white sm:text-lg">
                Smart Parking ALPR & Giám Sát Vận Hành
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    backendLive ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  <Radio className="h-3 w-3" aria-hidden="true" />
                  {backendLive
                    ? socketConnected
                      ? 'LIVE API + SOCKET.IO (/realtime)'
                      : 'LIVE API CONNECTED'
                    : 'PHIÊN XÁC THỰC CỤC BỘ (DEMO)'}
                </span>
                <span>•</span>
                {cameras.map((cam) => (
                  <span
                    key={cam.id}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      cam.status === 'ONLINE'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/25 font-bold text-rose-200'
                    }`}
                  >
                    <Camera className="h-2.5 w-2.5" aria-hidden="true" />
                    {cam.code}: {cam.status}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-xl border border-emerald-500/30 bg-slate-900 px-3 py-1.5 text-xs text-slate-200">
              {user.full_name} (
              <strong className="text-emerald-300">{user.role}</strong>)
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Đăng xuất
            </button>
          </div>
        </div>

        {/* Thanh Điều Hướng Desktop (chỉ hiển thị đúng phân hệ mà vai trò hiện tại được cấp quyền) */}
        <nav
          aria-label="Điều hướng phân hệ Desktop"
          className="mx-auto hidden max-w-7xl gap-1 px-4 md:flex"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = effectiveSection === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveSection(item.key)}
                className={`relative inline-flex items-center gap-2 px-4 py-3 text-sm font-medium transition ${
                  active
                    ? 'border-b-2 border-emerald-400 text-emerald-300'
                    : 'border-b-2 border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
                {item.badge ? (
                  <span className="rounded-full bg-rose-500/25 px-1.5 py-0.5 text-[11px] font-bold text-rose-200">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Nội Dung Chính Đã Khóa Theo Quyền RBAC */}
      <main className="mx-auto max-w-7xl px-4 py-6">
        {effectiveSection === 'gate' &&
          (user.role === 'ADMIN' || user.role === 'OPERATOR') && (
            <GateConsoleView
              sessions={sessions}
              latestEntry={latestEntry}
              latestExitAlert={latestExitAlert}
              barrierOpenNotice={barrierOpenNotice}
              onManualCorrectPlate={handleManualCorrectPlate}
              onConfirmCheckout={handleConfirmCheckout}
              onOpenManualBarrier={(reason) =>
                setBarrierOpenNotice(
                  `Đã kích hoạt mở Barrier thủ công bởi ${user.username}: ${reason}`,
                )
              }
              onSimulateScenario={handleSimulateGateScenario}
            />
          )}

        {effectiveSection === 'map' && (
          <ParkingMapPolygonView
            zones={zones}
            slots={slots}
            selectedZoneId={selectedZoneId}
            userRole={user.role}
            onSelectZone={setSelectedZoneId}
            onToggleSlotDemoStatus={handleToggleSlotStatus}
            onSaveNewPolygonSlot={handleSaveNewPolygonSlot}
            onSimulateMisparkedScenario={handleSimulateMisparked}
          />
        )}

        {effectiveSection === 'analytics' &&
          (user.role === 'ADMIN' || user.role === 'OPERATOR') && (
            <IncidentsAnalyticsView
              overview={overview}
              traffic={traffic}
              incidents={incidents}
              token={token}
              userRole={user.role}
              onQuickResolveIncident={(id, note) =>
                handleResolveIncident(id, note, null)
              }
              onSimulateCameraOffline={handleSimulateCameraOffline}
            />
          )}

        {effectiveSection === 'patrol' && (
          <MobilePatrolPwaView
            incidents={incidents}
            onPatrolLookup={handlePatrolLookup}
            onResolveWithPhoto={handleResolveIncident}
          />
        )}
      </main>

      {/* Thanh Điều Hướng Dưới Cùng Trên Điện Thoại */}
      <nav
        aria-label="Điều hướng di động"
        className="mobile-safe-bottom-bar fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-slate-800 bg-slate-950/95 pt-2 backdrop-blur-md md:hidden"
      >
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = effectiveSection === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveSection(item.key)}
              className={`relative flex flex-col items-center justify-center rounded-xl px-2.5 py-1 text-[11px] font-medium ${
                active
                  ? 'border-t-2 border-emerald-400 text-emerald-300'
                  : 'border-t-2 border-transparent text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="mt-0.5">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
