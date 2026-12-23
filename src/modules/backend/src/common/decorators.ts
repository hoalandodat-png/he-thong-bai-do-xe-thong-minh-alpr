import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export type UserRole = 'ADMIN' | 'OPERATOR' | 'GUARD';

export interface AuthenticatedUser {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  permissions?: string[];
}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const SKIP_ENVELOPE_KEY = 'skip_envelope';
export const SkipEnvelope = () => SetMetadata(SKIP_ENVELOPE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);
