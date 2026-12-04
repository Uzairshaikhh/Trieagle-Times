import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger, type ExceptionFilter } from '@nestjs/common';
import { Prisma } from '@trieagle/database';
import type { Request, Response } from 'express';

/**
 * Centralised error shape: { statusCode, error, message, code?, details?, requestId }.
 * Internal errors never leak stack traces or SQL to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const requestId = (req.headers['x-request-id'] as string) ?? null;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { error: 'Internal Server Error', message: 'An unexpected error occurred.' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body = typeof r === 'string' ? { error: exception.name, message: r } : { ...(r as object) };
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        body = { error: 'Conflict', message: 'A record with these unique values already exists.', code: 'UNIQUE_VIOLATION', details: exception.meta?.target };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = { error: 'Not Found', message: 'Record not found.', code: 'NOT_FOUND' };
      } else if (exception.code === 'P2003') {
        status = HttpStatus.CONFLICT;
        body = { error: 'Conflict', message: 'The record is referenced by other data.', code: 'FOREIGN_KEY_VIOLATION' };
      }
    }

    if (status >= 500) this.logger.error(`[${requestId ?? '-'}] ${req.method} ${req.url}`, exception instanceof Error ? exception.stack : String(exception));

    res.status(status).json({ statusCode: status, ...body, requestId });
  }
}
