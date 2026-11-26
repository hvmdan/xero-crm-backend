import { Logger, OnApplicationShutdown } from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '@/prisma/prisma.service';

/**
 * Populated from FRONTEND_URL in the constructor. The decorator is evaluated
 * before ConfigModule loads .env, so origin checks read this at handshake time.
 */
let allowedOrigins: string[] = [];

@WebSocketGateway({
  namespace: '/notifications',
  cors: {
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      // Non-browser clients (server-to-server) send no Origin header.
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error('Origin not allowed.'), false);
    },
    credentials: true,
  },
})
export class NotificationsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnApplicationShutdown
{
  private readonly logger = new Logger(NotificationsGateway.name);
  private readonly revalidationTimer: NodeJS.Timeout;

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    allowedOrigins = (this.config.get<string>('app.frontendUrl') ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    // Revoked/expired sessions must not keep an open socket indefinitely.
    this.revalidationTimer = setInterval(() => void this.revalidateSockets(), 60_000);
    this.revalidationTimer.unref?.();
  }

  onApplicationShutdown(): void {
    clearInterval(this.revalidationTimer);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ??
        client.handshake.headers.authorization?.replace('Bearer ', '');
      if (!token) throw new Error('No token supplied.');
      const payload = jwt.verify(token, this.config.get<string>('auth.accessSecret') ?? '') as {
        sub: string;
        tid: string;
        type: string;
        jti: string;
      };
      if (payload.type !== 'access' || !payload.jti) throw new Error('Invalid token type.');
      await this.assertActiveSession(payload.sub, payload.tid, payload.jti);
      client.data.userId = payload.sub;
      client.data.tenantId = payload.tid;
      client.data.sessionId = payload.jti;
      client.data.token = token;
      client.join(`tenant:${payload.tid}`);
      client.join(`tenant:${payload.tid}:user:${payload.sub}`);
    } catch (error) {
      this.logger.warn(`Socket rejected: ${(error as Error).message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug(`Socket disconnected: ${client.id}`);
  }

  private async assertActiveSession(userId: string, tenantId: string, sessionId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        tenantId,
        status: 'ACTIVE',
        emailVerifiedAt: { not: null },
        tenant: { status: { in: ['TRIAL', 'ACTIVE'] } },
        sessions: {
          some: { id: sessionId, revokedAt: null, expiresAt: { gt: new Date() } },
        },
      },
      select: { id: true },
    });
    if (!user) throw new Error('Session is no longer valid.');
  }

  private async revalidateSockets(): Promise<void> {
    if (!this.server) return;
    const sockets = await this.server.fetchSockets();
    for (const client of sockets) {
      const token = client.data.token as string | undefined;
      const sessionId = client.data.sessionId as string | undefined;
      if (!token || !sessionId) continue;
      try {
        const payload = jwt.verify(token, this.config.get<string>('auth.accessSecret') ?? '') as {
          sub: string;
          tid: string;
          jti: string;
        };
        await this.assertActiveSession(payload.sub, payload.tid, sessionId);
      } catch {
        this.logger.warn(`Disconnecting socket with revoked session: ${client.id}`);
        client.disconnect(true);
      }
    }
  }

  sendToUser(tenantId: string, userId: string, event: string, payload: unknown): void {
    // Socket.IO chains rooms as a union, so joining tenant + user rooms would
    // broadcast private notifications to every socket in the tenant.
    this.server?.to(`tenant:${tenantId}:user:${userId}`).emit(event, payload);
  }

  broadcast(tenantId: string, event: string, payload: unknown): void {
    this.server?.to(`tenant:${tenantId}`).emit(event, payload);
  }
}
