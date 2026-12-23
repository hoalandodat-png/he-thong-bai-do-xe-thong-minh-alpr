import {
  Body,
  Controller,
  Get,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import * as bcrypt from 'bcryptjs';
import { IsNotEmpty, IsString } from 'class-validator';
import { AuthenticatedUser, CurrentUser } from '../common/decorators';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { DatabaseService } from '../infra/database.service';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly jwtService: JwtService,
  ) {}

  @Post('login')
  @ApiOperation({ summary: 'Đăng nhập nhận Bearer JWT theo vai trò ADMIN / OPERATOR / GUARD' })
  async login(@Body() dto: LoginDto) {
    const { rows } = await this.db.query(
      `SELECT id, username, email, password_hash, full_name, role, permissions, is_active
       FROM users
       WHERE username = $1
       LIMIT 1`,
      [dto.username.trim()],
    );

    const user = rows[0];
    if (!user || !user.is_active) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác',
      });
    }

    const ok = await bcrypt.compare(dto.password, user.password_hash);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Tên đăng nhập hoặc mật khẩu không chính xác',
      });
    }

    await this.db.query(
      `UPDATE users SET last_login_at = NOW() WHERE id = $1`,
      [user.id],
    );

    const permissions: string[] = Array.isArray(user.permissions)
      ? user.permissions
      : [];

    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      permissions,
    });

    return {
      access_token: accessToken,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        permissions,
      },
    };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lấy thông tin tài khoản hiện tại từ JWT' })
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}
