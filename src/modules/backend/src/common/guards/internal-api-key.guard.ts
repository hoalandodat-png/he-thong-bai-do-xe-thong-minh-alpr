import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const provided = req.headers['x-internal-api-key'];
    const expected =
      process.env.INTERNAL_API_KEY || 'alpr_internal_secret_key_change_me_2026';

    if (typeof provided !== 'string' || provided.length < 16) {
      throw new UnauthorizedException({
        code: 'INVALID_INTERNAL_API_KEY',
        message: 'Thiếu hoặc sai header X-Internal-API-Key',
      });
    }

    const bufA = Buffer.from(provided, 'utf8');
    const bufB = Buffer.from(expected, 'utf8');
    if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
      throw new UnauthorizedException({
        code: 'INVALID_INTERNAL_API_KEY',
        message: 'X-Internal-API-Key không hợp lệ',
      });
    }
    return true;
  }
}
