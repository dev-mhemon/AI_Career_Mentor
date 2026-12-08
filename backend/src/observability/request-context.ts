import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

export interface RequestContextState {
  requestId: string;
  traceparent?: string;
}

const requestContextStorage = new AsyncLocalStorage<RequestContextState>();

const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;
const W3C_TRACEPARENT_PATTERN =
  /^[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/i;

function extractFirstHeaderValue(
  raw: string | string[] | undefined,
): string | undefined {
  if (typeof raw === 'string') {
    return raw.trim();
  }
  if (Array.isArray(raw) && typeof raw[0] === 'string') {
    return raw[0].trim();
  }
  return undefined;
}

/**
 * Validates an inbound `X-Request-Id` header or mints a fresh UUID v4 (`R38-OBS-001`).
 */
export function resolveCorrelationRequestId(
  rawHeader?: string | string[],
): string {
  const candidate = extractFirstHeaderValue(rawHeader);
  if (candidate && SAFE_REQUEST_ID_PATTERN.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}

/**
 * Validates a W3C `traceparent` header if supplied, ignoring malformed values.
 */
export function resolveTraceparent(
  rawHeader?: string | string[],
): string | undefined {
  const candidate = extractFirstHeaderValue(rawHeader);
  if (candidate && W3C_TRACEPARENT_PATTERN.test(candidate)) {
    return candidate.toLowerCase();
  }
  return undefined;
}

export function runWithRequestContext<T>(
  state: RequestContextState,
  fn: () => T,
): T {
  return requestContextStorage.run(state, fn);
}

export function getRequestContext(): RequestContextState | undefined {
  return requestContextStorage.getStore();
}

export function getCurrentRequestId(): string | null {
  return requestContextStorage.getStore()?.requestId ?? null;
}
