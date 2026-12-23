import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SKIP_ENVELOPE_KEY } from './decorators';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_ENVELOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) {
      return next.handle();
    }

    return next.handle().pipe(
      map((payload) => {
        if (
          payload &&
          typeof payload === 'object' &&
          'success' in payload &&
          ('data' in payload || 'error' in payload)
        ) {
          return payload;
        }
        if (
          payload &&
          typeof payload === 'object' &&
          '__meta' in payload &&
          'items' in payload
        ) {
          return {
            success: true,
            data: payload.items,
            meta: payload.__meta,
          };
        }
        return {
          success: true,
          data: payload ?? {},
          meta: {},
        };
      }),
    );
  }
}
