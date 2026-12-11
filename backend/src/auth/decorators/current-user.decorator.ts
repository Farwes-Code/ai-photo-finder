import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UserDto } from '@ai-photo-finder/shared';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): UserDto => {
    const request = ctx.switchToHttp().getRequest<{ user: UserDto }>();
    return request.user;
  },
);
