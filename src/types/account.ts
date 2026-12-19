export type AccountProvider = 'wechat' | 'qq'
export type AccountProfileStatus = 'active' | 'suspended' | 'closurePending'

export interface WechatClientContext {
  instanceId: string
  runtime: 'device' | 'devtools'
  platform: 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'unknown'
  appVersion: string
}

/** Where a new account came from, sent with WeChat sign-in (Server ADR 0103). */
export interface AcquisitionSource {
  scene?: number
  channel?: string
  /** The single-question challenge link the account arrived through (Client ADR 0044 §4). */
  shareToken?: string
}

export interface AccountProfile {
  id: string
  displayName: string
  /** Preset or learner-uploaded avatar; display only, so the preset ID is not kept. */
  avatarUrl: string | null
  maskedPhone: string | null
  provider: AccountProvider
  status: AccountProfileStatus
}

export interface AccountSession {
  accessToken: string
  /** Absolute Unix epoch in milliseconds. */
  expiresAt: number
  sessionId: string
  provider: AccountProvider
  account: AccountProfile
}

export interface AccountClosureRequest {
  closureRequestId: string
  scheduledCloseAt: string
  status: 'pending'
}

export interface AccountClosureAction {
  account: AccountProfile
  closureActionToken: string
  closureRequestId: string
  expiresAt: number
  scheduledCloseAt: string
}

export type AccountSessionResult
  = | { type: 'session', session: AccountSession }
    | {
      type: 'closure-reauth'
      account: AccountProfile
      closureReauthToken: string
      expiresAt: number
    }
    | { type: 'closure-action', action: AccountClosureAction }

export interface QqOAuthTransaction {
  authorizationUrl: string
  expiresAt: number | string
}

export type AccountFailureKind
  = | 'busy'
    | 'configuration'
    | 'invalid-response'
    | 'network'
    | 'server'
    | 'storage'
    | 'unauthorized'
    | 'validation'
    | 'wechat-login'
    | 'unknown'

export interface AccountFailure {
  kind: AccountFailureKind
  message: string
  code?: string
  requestId?: string
  statusCode?: number
}

export type AccountStatus
  = | 'idle'
    | 'restoring'
    | 'unauthenticated'
    | 'authenticating'
    | 'authenticated'
    | 'signing-out'

export type AccountSessionConfirmation
  = | 'checking'
    | 'confirmed'
    | 'expired'
    | 'not-required'
    | 'unavailable'

export interface AccountState {
  status: AccountStatus
  session: AccountSession | null
  error: AccountFailure | null
}

export type AccountAction
  = | { type: 'RESTORE_STARTED' }
    | { type: 'RESTORE_EMPTY' }
    | { type: 'RESTORE_SUCCEEDED', session: AccountSession }
    | { type: 'RESTORE_FAILED', error: AccountFailure, cachedSession?: AccountSession }
    | { type: 'AUTH_STARTED' }
    | { type: 'AUTH_SUCCEEDED', session: AccountSession }
    | { type: 'AUTH_FAILED', error: AccountFailure }
    | { type: 'LOGOUT_STARTED' }
    | { type: 'LOGGED_OUT', error?: AccountFailure }
    | { type: 'CLEAR_ERROR' }

/** The current User Agreement text, delivered by the server in titled sections (ADR 0041). */
export interface UserAgreementDocument {
  version: string
  /** `YYYY-MM-DD`. */
  effectiveDate: string
  title: string
  preamble: string[]
  sections: Array<{ title: string, paragraphs: string[] }>
}

/** Whether the signed-in account has accepted the current User Agreement version. */
export interface UserAgreementStatus {
  currentVersion: string
  acceptedVersion: string | null
  acceptanceRequired: boolean
}

/**
 * The consent gate for the current session. `required.kind` is `first` when the account never
 * accepted any version and `updated` after a revision; `unavailable` never blocks the learner.
 */
export type UserAgreementGate
  = | { status: 'unknown' }
    | { status: 'checking' }
    | { status: 'unavailable' }
    | { status: 'accepted' }
    | { status: 'required', kind: 'first' | 'updated', version: string }
