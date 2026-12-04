import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { tap, type Observable } from 'rxjs';

/**
 * Generation counter for the public-content cache. Any successful staff write (publishing,
 * withdrawing or editing a story, curating the homepage, pausing an ad…) bumps it, so a
 * takedown is never served from cache. Single-process: with several API instances, move this
 * to Redis (see documentation/deployment) or set the cache TTL to 0.
 */
export const publicCache = {
  generation: 0,
  bump() {
    this.generation++;
  },
};

@Injectable()
export class PublicCacheInvalidator implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<{ method: string; user?: unknown }>();
    const writes = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && Boolean(req.user);
    return writes ? next.handle().pipe(tap(() => publicCache.bump())) : next.handle();
  }
}
