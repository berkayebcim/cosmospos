import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export function requestMetaFrom(req: Request & { id?: string }): RequestMeta {
  return {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
    requestId: req.id ?? null,
  };
}

/** Client IP (respecting TRUST_PROXY), user agent and request id for audit records. */
export const ReqMeta = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  requestMetaFrom(ctx.switchToHttp().getRequest()),
);
