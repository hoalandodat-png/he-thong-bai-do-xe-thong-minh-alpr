import { io, Socket } from 'socket.io-client';
import { WS_REALTIME_URL } from './api-client';

const VALID_ROOM_RE =
  /^(gate:[0-9a-fA-F-]{36}|zone:[0-9a-fA-F-]{36}|ops:alerts)$/;

export function filterValidRooms(rooms: string[]): string[] {
  return rooms.filter((r) => VALID_ROOM_RE.test(r));
}

export function connectRealtimeSocket(
  rooms: string[],
  handlers: {
    onConnectChange?: (connected: boolean) => void;
    onGateEntry?: (payload: any) => void;
    onGateExit?: (payload: any) => void;
    onGateSessionUpdated?: (payload: any) => void;
    onZoneSlotsUpdated?: (payload: any) => void;
    onIncidentCreated?: (payload: any) => void;
    onIncidentResolved?: (payload: any) => void;
    onCameraStatusChanged?: (payload: any) => void;
  },
  token?: string | null,
): Socket {
  const validRooms = filterValidRooms(rooms);
  const socket = io(WS_REALTIME_URL, {
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    timeout: 4000,
    auth: token ? { token } : undefined,
  });

  socket.on('connect', () => {
    handlers.onConnectChange?.(true);
    if (validRooms.length > 0) {
      socket.emit('room:subscribe', { rooms: validRooms });
    }
  });

  socket.on('disconnect', () => {
    handlers.onConnectChange?.(false);
  });

  socket.on('connect_error', () => {
    handlers.onConnectChange?.(false);
  });

  if (handlers.onGateEntry) socket.on('gate:entry', handlers.onGateEntry);
  if (handlers.onGateExit) socket.on('gate:exit', handlers.onGateExit);
  if (handlers.onGateSessionUpdated)
    socket.on('gate:session-updated', handlers.onGateSessionUpdated);
  if (handlers.onZoneSlotsUpdated)
    socket.on('zone:slots-updated', handlers.onZoneSlotsUpdated);
  if (handlers.onIncidentCreated)
    socket.on('incident:created', handlers.onIncidentCreated);
  if (handlers.onIncidentResolved)
    socket.on('incident:resolved', handlers.onIncidentResolved);
  if (handlers.onCameraStatusChanged)
    socket.on('camera:status-changed', handlers.onCameraStatusChanged);

  return socket;
}
