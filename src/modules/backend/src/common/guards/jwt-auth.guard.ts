import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader: string | undefined = req.headers['authorization'];
    const queryToken: string | undefined = req.query?.token;

    let token: string | undefined;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (typeof queryToken === 'string' && queryToken.length > 10) {
      token = queryToken;
    }

    if (!token) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Yêu cầu đăng nhập (Bearer JWT)',
      });
    }

    try {
      const payload = await this.jwtService.verifyAsync(token, {
        secret:
          process.env.JWT_SECRET ||
          'alpr_jwt_secret_key_change_me_in_production_2026',
      });
      req.user = {
        id: payload.sub,
        username: payload.username,
        full_name: payload.full_name,
        role: payload.role,
        permissions: Array.isArray(payload.permissions) ? payload.permissions : [],
      };
      return true;
    } catch {
      throw new UnauthorizedException({
        code: 'TOKEN_EXPIRED_OR_INVALID',
        message: 'Token đăng nhập không hợp lệ hoặc đã hết hạn',
      });
    }
  }
}
