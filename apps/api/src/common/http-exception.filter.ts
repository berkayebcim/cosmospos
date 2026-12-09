import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@cosmospos/types';
import { reportError } from './error-reporting.js';
import { Prisma } from '../generated/prisma/client.js';

/**
 * Uniform error body. Unexpected errors never leak stack traces or internal
 * messages to clients; they are logged with the request id instead.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();

    let body: ApiErrorBody;
    const mapped = mapDatabaseError(exception);
    if (mapped) {
      body = { ...mapped, requestId: req.id };
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : Array.isArray((response as { message?: unknown }).message)
            ? 'Validation failed'
            : String((response as { message?: unknown }).message ?? exception.message);
      body = {
        statusCode: status,
        error: HttpStatus[status] ?? 'Error',
        message,
        requestId: req.id,
        details:
          typeof response === 'object' && Array.isArray((response as { message?: unknown }).message)
            ? (response as { message: unknown }).message
            : ((response as { details?: unknown }).details ?? undefined),
      };
    } else {
      this.logger.error(
        `Unhandled error [${req.id ?? '-'}] ${req.method} ${req.url.split('?')[0]}: ${(exception as Error)?.stack ?? String(exception)}`,
      );
      reportError(exception, {
        requestId: req.id,
        method: req.method,
        // The route pattern, not the URL: QR and display tokens are in the path.
        path: String((req.route as { path?: unknown } | undefined)?.path ?? 'unknown'),
      });
      body = {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        error: 'INTERNAL_SERVER_ERROR',
        message: 'Beklenmeyen bir hata oluştu.',
        requestId: req.id,
      };
    }
    res.status(body.statusCode).json(body);
  }
}

/**
 * Known database errors become client errors instead of 500s:
 * unique violation -> 409, missing record -> 404, ledger immutability -> 409.
 */
export function mapDatabaseError(exception: unknown): Omit<ApiErrorBody, 'requestId'> | null {
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2002') {
      return { statusCode: 409, error: 'CONFLICT', message: 'Bu kayıt zaten mevcut.' };
    }
    if (exception.code === 'P2025') {
      return { statusCode: 404, error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' };
    }
  }
  const message = (exception as { message?: unknown } | null)?.message;
  if (typeof message === 'string' && message.includes('COSMOSPOS_IMMUTABLE')) {
    return {
      statusCode: 409,
      error: 'CONFLICT',
      message: 'Finansal ve denetim kayıtları değiştirilemez veya silinemez.',
    };
  }
  return null;
}
