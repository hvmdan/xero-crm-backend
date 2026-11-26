import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { Request } from 'express';

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: Record<string, unknown>;
  timestamp: string;
  path: string;
}

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponse<T>> {
    const request = context.switchToHttp().getRequest<Request>();
    return next.handle().pipe(
      map((data) => {
        if (data && typeof data === 'object' && 'items' in data && 'meta' in data) {
          const result = data as unknown as { items: T; meta: Record<string, unknown> };
          return {
            success: true,
            data: result.items,
            meta: result.meta,
            timestamp: new Date().toISOString(),
            path: request?.originalUrl ?? '',
          };
        }
        return {
          success: true,
          data,
          timestamp: new Date().toISOString(),
          path: request?.originalUrl ?? '',
        };
      }),
    );
  }
}
