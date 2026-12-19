import type {
  AccountAction,
  AccountFailure,
  AccountFailureKind,
  AccountProfile,
  AccountProvider,
  AccountSession,
  AccountState,
} from '@/types/account'

const ACCOUNT_SESSION_EXPIRY_SKEW_MS = 30_000

export const initialAccountState: AccountState = {
  status: 'idle',
  session: null,
  error: null,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function unwrapData(value: unknown): unknown {
  return isRecord(value) && 'data' in value ? value.data : value
}

function readRequiredString(value: unknown, field: string): string {
  if (typeof value === 'string' && value.trim())
    return value.trim()
  throw new Error(`Invalid account response field: ${field}`)
}

function readOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function parseExpiry(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value))
    return value < 1_000_000_000_000 ? value * 1_000 : value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed))
      return parsed
    const numeric = Number(value)
    if (Number.isFinite(numeric) && value.trim())
      return numeric < 1_000_000_000_000 ? numeric * 1_000 : numeric
  }
  throw new Error('Invalid account response field: expiresAt')
}

function parseProvider(value: unknown): AccountProvider {
  if (value === 'wechat' || value === 'qq')
    return value
  throw new Error('Invalid account response field: provider')
}

export function parseAccountProfile(value: unknown): AccountProfile {
  const unwrapped = unwrapData(value)
  const payload = isRecord(unwrapped) && 'account' in unwrapped ? unwrapped.account : unwrapped
  if (!isRecord(payload))
    throw new Error('Invalid account response: account must be an object')
  const status = payload.status
  if (status !== 'active' && status !== 'suspended' && status !== 'closurePending')
    throw new Error('Invalid account response field: status')

  return {
    id: readRequiredString(payload.id ?? payload.accountId, 'account.id'),
    displayName: readRequiredString(payload.displayName ?? payload.nickname, 'account.displayName'),
    // Sessions cached before API 9.0.0 also carry avatarPresetId; it is ignored.
    avatarUrl: readOptionalString(payload.avatarUrl),
    maskedPhone: readOptionalString(payload.maskedPhone),
    provider: parseProvider(payload.provider),
    status,
  }
}

export function parseAccountSession(value: unknown, now = Date.now()): AccountSession {
  const payload = unwrapData(value)
  if (!isRecord(payload))
    throw new Error('Invalid account response: session must be an object')
  const session: AccountSession = {
    accessToken: readRequiredString(payload.accessToken, 'accessToken'),
    expiresAt: parseExpiry(payload.expiresAt),
    sessionId: readRequiredString(payload.sessionId, 'sessionId'),
    provider: parseProvider(payload.provider),
    account: parseAccountProfile(payload.account),
  }
  if (!isAccountSessionUsable(session, now))
    throw new Error('Invalid account response: session is already expired')
  return session
}

export function isAccountSessionUsable(
  session: AccountSession,
  now = Date.now(),
  expirySkewMs = ACCOUNT_SESSION_EXPIRY_SKEW_MS,
): boolean {
  return Boolean(session.accessToken) && session.expiresAt > now + Math.max(0, expirySkewMs)
}

export function normalizeWechatLoginCode(value: string): string | null {
  const normalized = value.trim()
  return normalized || null
}

function readFailureKind(value: unknown): AccountFailureKind | null {
  const allowedKinds: AccountFailureKind[] = [
    'busy',
    'configuration',
    'invalid-response',
    'network',
    'server',
    'storage',
    'unauthorized',
    'validation',
    'wechat-login',
    'unknown',
  ]
  return typeof value === 'string' && allowedKinds.includes(value as AccountFailureKind)
    ? value as AccountFailureKind
    : null
}

export function toAccountFailure(error: unknown, fallbackMessage = '账户操作失败，请稍后重试。'): AccountFailure {
  if (isRecord(error)) {
    return {
      kind: readFailureKind(error.kind) ?? 'unknown',
      message: readOptionalString(error.message) ?? fallbackMessage,
      code: readOptionalString(error.code) ?? undefined,
      requestId: readOptionalString(error.requestId) ?? undefined,
      statusCode: typeof error.statusCode === 'number' ? error.statusCode : undefined,
    }
  }
  return error instanceof Error
    ? { kind: 'unknown', message: error.message || fallbackMessage }
    : { kind: 'unknown', message: fallbackMessage }
}

export function reduceAccountState(state: AccountState, action: AccountAction): AccountState {
  switch (action.type) {
    case 'RESTORE_STARTED': return { ...state, status: 'restoring', error: null }
    case 'RESTORE_EMPTY': return { ...initialAccountState, status: 'unauthenticated' }
    case 'RESTORE_SUCCEEDED':
    case 'AUTH_SUCCEEDED': return { ...state, status: 'authenticated', session: action.session, error: null }
    case 'RESTORE_FAILED': return {
      ...state,
      status: action.cachedSession ? 'authenticated' : 'unauthenticated',
      session: action.cachedSession ?? null,
      error: action.error,
    }
    case 'AUTH_STARTED': return { ...state, status: 'authenticating', error: null }
    case 'AUTH_FAILED': return { ...state, status: state.session ? 'authenticated' : 'unauthenticated', error: action.error }
    case 'LOGOUT_STARTED': return { ...state, status: 'signing-out', error: null }
    case 'LOGGED_OUT': return { ...initialAccountState, status: 'unauthenticated', error: action.error ?? null }
    case 'CLEAR_ERROR': return { ...state, error: null }
  }
}

/** Keep protocol and host errors out of operation feedback. */
export function getAccountOperationMessage(error: unknown, fallbackMessage: string): string {
  const failure = toAccountFailure(error)
  if (failure.kind === 'unauthorized')
    return failure.code === 'LOGIN_REQUIRED' ? '请先登录账户。' : '登录已失效，请重新登录。'
  if (failure.code === 'PRIVACY_AUTHORIZATION_REQUIRED')
    return failure.message
  return fallbackMessage
}
