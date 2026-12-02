import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { MetricsService } from './metrics.service';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRACEPARENT_PATTERN = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i;
const SILENT_PATHS = ['/api/v1/health', '/api/v1/metrics', '/metrics'];

interface RequestWithContext extends Request {
  requestId?: string;
}

/**
 * Assigns a correlation id to every request (echoed as `x-request-id`), emits a
 * structured access log line and records HTTP metrics. Applied globally from
 * main.ts so it also covers requests rejected by guards.
 */
export class RequestContextMiddleware {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly metrics: MetricsService) {}

  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const headerValue = req.headers['x-request-id'];
    const requestId = (Array.isArray(headerValue) ? headerValue[0] : headerValue) || randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    // Propagate the W3C trace context when an upstream proxy / OpenTelemetry
    // Collector injects one, so traces line up with the request log.
    const traceparent = req.headers['traceparent'];
    const traceparentValue = Array.isArray(traceparent) ? traceparent[0] : traceparent;
    const traceId = traceparentValue ? TRACEPARENT_PATTERN.exec(traceparentValue)?.[1] : undefined;
    if (traceId) res.setHeader('x-trace-id', traceId);

    const startedAt = process.hrtime.bigint();
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0];
    const silent = SILENT_PATHS.some((prefix) => path.startsWith(prefix));

    res.on('finish', () => {
      const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9;
      const route = this.normalizeRoute(req);
      this.metrics.recordHttpRequest(req.method, route, res.statusCode, seconds);
      if (!silent) {
        const traceSuffix = traceId ? ` trace=${traceId}` : '';
        this.logger.log(
          `${req.method} ${path} ${res.statusCode} ${Math.round(seconds * 1000)}ms rid=${requestId}${traceSuffix}`,
        );
      }
    });

    next();
  }

  private normalizeRoute(req: Request): string {
    const routePath = req.route?.path as string | undefined;
    const base = req.baseUrl ?? '';
    if (routePath) return `${base}${routePath}` || '/';
    const raw = (req.originalUrl ?? req.url ?? '').split('?')[0];
    return raw
      .split('/')
      .map((segment) => (UUID_PATTERN.test(segment) || /^\d+$/.test(segment) ? ':id' : segment))
      .join('/');
  }
}
