import { randomUUID } from 'node:crypto';

export type OAuthStage =
  | 'OAUTH_CONFIG'
  | 'STATE_CLASSIFICATION'
  | 'STATE_VALIDATION'
  | 'STATE_CONSUMPTION'
  | 'D08_AUTHORIZATION'
  | 'TOKEN_EXCHANGE'
  | 'OIDC_VALIDATION'
  | 'D07_AUTHORIZATION'
  | 'D09_ACTIVATION'
  | 'LINK_TRANSACTION'
  | 'SESSION_CREATION';

export type OAuthStageOutcome = 'ok' | 'rejected' | 'error';

export type SafeDiagnosticValue = string | number | boolean | null | undefined;

export type ClosedAuthErrorCode =
  'institutional_access_denied' | 'oauth_state_invalid' | 'auth_unavailable' | 'oauth_cancelled';

export interface OAuthDiagnostics {
  readonly correlationId: string;
  emit(
    stage: OAuthStage,
    outcome: OAuthStageOutcome,
    details?: Record<string, SafeDiagnosticValue>,
  ): void;
  setOutcomeCode(code: ClosedAuthErrorCode): void;
  getOutcomeCode(): ClosedAuthErrorCode | undefined;
}

const SAFE_TOKEN_REGEX = /^[A-Za-z0-9_.:-]{1,64}$/;
const SQLSTATE_REGEX = /^[0-9A-Z]{5}$/;

const FORBIDDEN_KEYS = new Set([
  'url',
  'location',
  'state',
  'code',
  'token',
  'idtoken',
  'accesstoken',
  'refreshtoken',
  'cookie',
  'cookies',
  'password',
  'secret',
  'codeverifier',
  'nonce',
  'email',
  'authorization',
  'errordescription',
]);

function sanitizeDetailValue(
  value: SafeDiagnosticValue,
): string | number | boolean | null | undefined {
  if (value === undefined || value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    if (value.startsWith('/')) {
      return /^\/[A-Za-z0-9/_-]{0,120}$/.test(value) ? value : '[redacted-path]';
    }
    return SAFE_TOKEN_REGEX.test(value) ? value : '[redacted]';
  }
  return undefined;
}

export function extractSafeErrorCode(raw: string | null | undefined): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  return SAFE_TOKEN_REGEX.test(raw) ? raw : undefined;
}

export function safeErrorInfo(error: unknown): Record<string, SafeDiagnosticValue> {
  const info: Record<string, SafeDiagnosticValue> = {
    errorName:
      error instanceof Error ? (extractSafeErrorCode(error.name) ?? 'Error') : typeof error,
  };
  if (error && typeof error === 'object') {
    const record = error as {
      code?: unknown;
      status?: unknown;
      statusCode?: unknown;
      body?: { code?: unknown };
      cause?: unknown;
    };
    if (typeof record.code === 'string') {
      if (SQLSTATE_REGEX.test(record.code)) info.sqlState = record.code;
      else {
        const safeCode = extractSafeErrorCode(record.code);
        if (safeCode) info.errorCode = safeCode;
      }
    }
    const status = typeof record.status === 'number' ? record.status : record.statusCode;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      info.httpStatus = status;
    }
    if (record.body && typeof record.body === 'object' && typeof record.body.code === 'string') {
      const bodyCode = extractSafeErrorCode(record.body.code);
      if (bodyCode) info.betterAuthCode = bodyCode;
    }
    if (record.cause && typeof record.cause === 'object') {
      const causeRecord = record.cause as { code?: unknown; name?: unknown };
      if (typeof causeRecord.code === 'string' && SQLSTATE_REGEX.test(causeRecord.code)) {
        info.causeSqlState = causeRecord.code;
      }
      if (record.cause instanceof Error) {
        info.causeName = extractSafeErrorCode(record.cause.name) ?? 'Error';
      }
    }
  }
  return info;
}

export function createOAuthDiagnostics(correlationId = randomUUID()): OAuthDiagnostics {
  let outcomeCode: ClosedAuthErrorCode | undefined;
  return {
    correlationId,
    emit(stage, outcome, details) {
      const event: Record<string, SafeDiagnosticValue> = {
        correlationId,
        stage,
        outcome,
      };
      if (details) {
        for (const [key, value] of Object.entries(details)) {
          if (FORBIDDEN_KEYS.has(key.toLowerCase())) continue;
          const clean = sanitizeDetailValue(value);
          if (clean !== undefined) event[key] = clean;
        }
      }
      const line = JSON.stringify(event);
      if (outcome === 'ok') console.info(line);
      else console.error(line);
    },
    setOutcomeCode(code) {
      outcomeCode = code;
    },
    getOutcomeCode() {
      return outcomeCode;
    },
  };
}
