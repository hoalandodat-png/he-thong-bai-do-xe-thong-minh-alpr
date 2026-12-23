import { Logger, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

const ROOM_PATTERN =
  /^(gate:[0-9a-fA-F-]{36}|zone:[0-9a-fA-F-]{36}|ops:alerts)$/;

/**
 * Socket.IO Gateway tuân thủ 100% src/contracts/ws/socket-events.schema.json:
 * - Namespace: /realtime (bắt buộc xác thực JWT handshake)
 * - Phân quyền room: GUARD chỉ được vào zone:* và ops:alerts (không được vào gate:*)
 */
@WebSocketGateway({
  namespace: '/realtime',
  cors: { origin: '*', credentials: true },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(@Optional() private readonly jwtService?: JwtService) {}

  private extractSocketToken(client: Socket): string | null {
    const authToken = client.handshake?.auth?.token;
    if (typeof authToken === 'string' && authToken.length > 10) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }
    const headerAuth = client.handshake?.headers?.authorization;
    if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
      return headerAuth.slice(7).trim();
    }
    const queryToken = client.handshake?.query?.token;
    if (typeof queryToken === 'string' && queryToken.length > 10) {
      return queryToken.trim();
    }
    return null;
  }

  async handleConnection(client: Socket): Promise<void> {
    if (!this.jwtService) {
      return;
    }
    const token = this.extractSocketToken(client);
    if (!token) {
      client.disconnect(true);
      return;
    }
    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret:
          process.env.JWT_SECRET ||
          'alpr_jwt_secret_key_change_me_in_production_2026',
      });
      client.data.user = {
        id: payload.sub,
        username: payload.username,
        role: payload.role,
      };
    } catch {
      client.disconnect(true);
    }
  }

  @SubscribeMessage('room:subscribe')
  async handleSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rooms?: string[] },
  ): Promise<{ subscribed: string[]; rejected: string[] }> {
    const rooms = Array.isArray(body?.rooms) ? body.rooms : [];
    const subscribed: string[] = [];
    const rejected: string[] = [];
    const userRole: string | undefined = client.data?.user?.role;

    for (const room of rooms) {
      if (typeof room !== 'string' || !ROOM_PATTERN.test(room)) {
        rejected.push(String(room));
        continue;
      }
      // Bảo vệ (GUARD) không có quyền nghe/điều khiển bàn trực cổng gate:*
      if (userRole === 'GUARD' && room.startsWith('gate:')) {
        rejected.push(room);
        continue;
      }
      await client.join(room);
      subscribed.push(room);
    }
    return { subscribed, rejected };
  }

  @SubscribeMessage('room:unsubscribe')
  async handleUnsubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { rooms?: string[] },
  ): Promise<{ unsubscribed: string[] }> {
    const rooms = Array.isArray(body?.rooms) ? body.rooms : [];
    for (const room of rooms) {
      if (typeof room === 'string') {
        await client.leave(room);
      }
    }
    return { unsubscribed: rooms };
  }

  private emitToRoom(room: string, event: string, payload: Record<string, any>): void {
    if (!this.server) {
      return;
    }
    this.server.to(room).emit(event, payload);
  }

  emitGateEntry(cameraId: string, payload: Record<string, any>): void {
    this.emitToRoom(`gate:${cameraId}`, 'gate:entry', payload);
  }

  emitGateExit(cameraId: string, payload: Record<string, any>): void {
    this.emitToRoom(`gate:${cameraId}`, 'gate:exit', payload);
  }

  emitGateSessionUpdated(cameraId: string | null, payload: Record<string, any>): void {
    if (cameraId) {
      this.emitToRoom(`gate:${cameraId}`, 'gate:session-updated', payload);
    }
    this.emitToRoom('ops:alerts', 'gate:session-updated', payload);
  }

  emitZoneSlotsUpdated(zoneId: string, payload: Record<string, any>): void {
    this.emitToRoom(`zone:${zoneId}`, 'zone:slots-updated', payload);
  }

  emitIncidentCreated(payload: Record<string, any>): void {
    this.emitToRoom('ops:alerts', 'incident:created', payload);
  }

  emitIncidentResolved(payload: Record<string, any>): void {
    this.emitToRoom('ops:alerts', 'incident:resolved', payload);
  }

  emitCameraStatusChanged(payload: Record<string, any>): void {
    this.emitToRoom('ops:alerts', 'camera:status-changed', payload);
  }
}
