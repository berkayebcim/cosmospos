import * as Sentry from '@sentry/node';
import type { ApiEnv } from '../config/env.js';
import { APP_VERSION } from './version.js';

/**
 * Unexpected (5xx) errors go to Sentry when SENTRY_DSN is set. Only the stack trace,
 * method, path and request id are sent: no bodies, query strings, headers, cookies,
 * users or IPs.
 */
export function initErrorReporting(env: Pick<ApiEnv, 'SENTRY_DSN' | 'NODE_ENV'>): void {
  if (!env.SENTRY_DSN) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    release: APP_VERSION,
    // Only crash capture; no console, HTTP or query instrumentation (could carry personal data).
    defaultIntegrations: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
      Sentry.linkedErrorsIntegration(),
    ],
    beforeSend: scrubEvent,
  });
}

type ErrorEvent = Sentry.ErrorEvent;

/** Drops personal data; Prisma messages can quote the values of the failed query. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  delete event.server_name;
  for (const ex of event.exception?.values ?? []) {
    if (ex.value)
      ex.value = ex.value
        .split('\n')[0]!
        .slice(0, 200)
        .replace(/\S+@\S+/g, '[e-posta]');
  }
  return event;
}

export function reportError(
  error: unknown,
  context: { requestId?: string; method: string; path: string },
): void {
  if (!Sentry.isInitialized()) return;
  Sentry.captureException(error, {
    tags: { request_id: context.requestId, method: context.method, path: context.path },
  });
}
