import type { HttpFileUploadClient } from '@/api/file-upload'
import type { ServerOperationBody, ServerOperationResponse } from '@/api/generated/server-api'
import type { HttpRequestClient } from '@/api/request'
import type {
  AccountClosureAction,
  AccountClosureRequest,
  AccountProfile,
  AccountSession,
  AccountSessionResult,
  AcquisitionSource,
  QqOAuthTransaction,
  UserAgreementDocument,
  UserAgreementStatus,
  WechatClientContext,
} from '@/types/account'
import { HttpRequestError } from '@/api/request'
import { normalizeWechatLoginCode } from '@/domain/account'

export const ACCOUNT_FIXTURE_DEFAULT_DISPLAY_NAME = 'Contexta_Learner'
export const ACCOUNT_FIXTURE_DEFAULT_AVATAR_URL = 'https://assets.mycontexta.com/avatars/v1/anonymous-avatar-01.webp'

export const ACCOUNT_API_PATHS = Object.freeze({
  wechatLogin: '/api/v1/auth/wechat/login',
  qqTransactions: '/api/v1/auth/qq/transactions',
  qqHandoffExchange: '/api/v1/auth/qq/handoffs/exchange',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  currentAccount: '/api/v1/me',
  updateProfile: '/api/v1/me/profile',
  avatar: '/api/v1/me/avatar',
  wechatPhone: '/api/v1/me/phone/wechat',
  closureRequests: '/api/v1/me/closure-requests',
  userAgreement: '/api/v1/legal/user-agreement',
  userAgreementAcceptance: '/api/v1/me/user-agreement-acceptance',
  cancelClosure: (closureRequestId: string) => `/api/v1/me/closure-requests/${encodeURIComponent(closureRequestId)}/cancel`,
})

export interface AccountRepository {
  loginWithWechat: (
    code: string,
    purpose?: 'login' | 'account-closure',
    client?: WechatClientContext,
    options?: { acceptedUserAgreementVersion?: string, acquisition?: AcquisitionSource },
  ) => Promise<AccountSessionResult>
  createQqOAuthTransaction: (input: {
    codeChallenge: string
    purpose: 'login' | 'account-closure'
  }) => Promise<QqOAuthTransaction>
  exchangeQqHandoff: (input: { handoffCode: string, codeVerifier: string }) => Promise<AccountSessionResult>
  refreshQqSession: () => Promise<AccountSession>
  getCurrentAccount: (accessToken: string) => Promise<AccountProfile>
  updateNickname: (accessToken: string, nickname: string, idempotencyKey: string) => Promise<AccountProfile>
  /** WeChat mini program only: `filePath` is the temporary file from `chooseAvatar`. */
  uploadAvatar: (accessToken: string, input: { filePath: string, idempotencyKey: string }) => Promise<AccountProfile>
  updatePhoneWithWechatCode: (accessToken: string, input: {
    phoneCode: string
    loginCode?: string
    idempotencyKey: string
  }) => Promise<AccountProfile>
  createClosureRequest: (input: {
    closureReauthToken: string
    idempotencyKey: string
  }) => Promise<AccountClosureRequest>
  cancelClosureRequest: (input: {
    closureRequestId: string
    closureActionToken: string
    idempotencyKey: string
  }) => Promise<void>
  logout: (accessToken: string) => Promise<void>
  /** Public: readable before signing in, e.g. from the login sheet. */
  getUserAgreement: () => Promise<UserAgreementDocument>
  getUserAgreementStatus: (accessToken: string) => Promise<UserAgreementStatus>
  /** Rejects with {@link UserAgreementOutdatedError} when `version` is no longer current. */
  acceptUserAgreement: (accessToken: string, version: string) => Promise<UserAgreementStatus>
}

export class AccountRepositoryError extends Error {
  readonly kind: 'configuration' | 'invalid-response' | 'unauthorized' | 'validation'
  readonly code?: string

  constructor(
    kind: AccountRepositoryError['kind'],
    message: string,
    code?: string,
  ) {
    super(message)
    this.name = 'AccountRepositoryError'
    this.kind = kind
    this.code = code
  }
}

/** The accepted version was replaced by a newer one; the learner must read and accept again. */
export class UserAgreementOutdatedError extends Error {
  readonly currentVersion: string | null

  constructor(currentVersion: string | null) {
    super('用户服务协议已更新，请阅读后重新确认。')
    this.name = 'UserAgreementOutdatedError'
    this.currentVersion = currentVersion
  }
}

function outdatedVersionOf(error: unknown): string | null | undefined {
  if (!(error instanceof HttpRequestError) || error.code !== 'USER_AGREEMENT_VERSION_OUTDATED')
    return undefined
  const details = (error.response as { details?: { currentVersion?: unknown } } | undefined)?.details
  return typeof details?.currentVersion === 'string' ? details.currentVersion : null
}

function requireValue(value: string, message: string): string {
  const normalized = value.trim()
  if (!normalized)
    throw new AccountRepositoryError('validation', message)
  return normalized
}

function requireNickname(value: string): string {
  const nickname = value.trim()
  if (!nickname || nickname.length > 32)
    throw new AccountRepositoryError('validation', '昵称需为 1–32 个字符。')
  return nickname
}

type RemoteAccount = ServerOperationResponse<'getMyProfile'>['account']

function mapProfile(
  account: Omit<RemoteAccount, 'loginProviders' | 'maskedPhone'> & Partial<Pick<RemoteAccount, 'loginProviders' | 'maskedPhone'>>,
  provider?: 'wechat' | 'qq',
): AccountProfile {
  return {
    id: account.accountId,
    displayName: account.nickname,
    avatarUrl: account.avatar.url,
    maskedPhone: account.maskedPhone ?? null,
    provider: provider ?? account.loginProviders?.[0] ?? 'wechat',
    status: account.status,
  }
}

const AVATAR_SERVICE_UNAVAILABLE_CODES = new Set([
  'AVATAR_STORAGE_UNAVAILABLE',
  'AVATAR_UPLOAD_NOT_AVAILABLE',
  'INTERNAL_ERROR',
])

/** Replaces Server and host messages with avatar feedback the learner can act on. */
function toAvatarUploadError(error: unknown): unknown {
  if (!(error instanceof HttpRequestError) || error.kind === 'unauthorized')
    return error
  let message = '头像没有更新，请重试。'
  if (error.kind === 'network')
    message = '网络连接失败，头像没有更新，请重试。'
  else if (error.code === 'RATE_LIMITED' || error.statusCode === 429)
    message = '今天更换头像的次数已用完，请明天再试。'
  else if (error.code === 'AVATAR_IMAGE_INVALID')
    message = '这张图片无法使用，请换一张。'
  else if ((error.code && AVATAR_SERVICE_UNAVAILABLE_CODES.has(error.code)) || (error.statusCode ?? 0) >= 500)
    message = '头像服务暂时不可用，请稍后再试。'
  return new HttpRequestError({
    kind: error.kind,
    message,
    statusCode: error.statusCode,
    code: error.code,
    requestId: error.requestId,
  })
}

function mapSession(
  response: Extract<
    ServerOperationResponse<'loginWithWechat'> | ServerOperationResponse<'exchangeQqHandoff'>,
    { purpose: 'login' }
  >,
  provider: 'wechat' | 'qq',
): AccountSession {
  return {
    accessToken: response.accessToken,
    expiresAt: Date.parse(response.accessTokenExpiresAt),
    sessionId: response.sessionId,
    provider,
    account: mapProfile(response.account, provider),
  }
}

function mapSessionResult(
  response: ServerOperationResponse<'loginWithWechat'> | ServerOperationResponse<'exchangeQqHandoff'>,
  provider: 'wechat' | 'qq',
): AccountSessionResult {
  if (response.purpose === 'login')
    return { type: 'session', session: mapSession(response, provider) }
  if (response.purpose === 'accountClosure') {
    return {
      type: 'closure-reauth',
      account: mapProfile(response.account, provider),
      closureReauthToken: response.closureReauthToken,
      expiresAt: Date.parse(response.expiresAt),
    }
  }
  const action: AccountClosureAction = {
    account: mapProfile(response.account, provider),
    closureActionToken: response.closureActionToken,
    closureRequestId: response.closureRequestId,
    expiresAt: Date.parse(response.expiresAt),
    scheduledCloseAt: response.scheduledCloseAt,
  }
  return { type: 'closure-action', action }
}

export function createRemoteAccountRepository(options: {
  requestClient: HttpRequestClient
  uploadClient?: HttpFileUploadClient
}): AccountRepository {
  const { requestClient, uploadClient } = options
  return {
    async loginWithWechat(code, purpose = 'login', client, options) {
      const normalizedCode = normalizeWechatLoginCode(code)
      if (!normalizedCode)
        throw new AccountRepositoryError('validation', '无法获取有效的微信登录凭证。')
      const acceptedVersion = purpose === 'login' ? options?.acceptedUserAgreementVersion : undefined
      const body: ServerOperationBody<'loginWithWechat'> = {
        code: normalizedCode,
        purpose,
        ...(acceptedVersion ? { acceptedUserAgreementVersion: acceptedVersion } : {}),
        ...(purpose === 'login' && options?.acquisition ? { acquisition: options.acquisition } : {}),
        ...(client ? { client } : {}),
      }
      const response = await requestClient.request<ServerOperationResponse<'loginWithWechat'>>({
        path: ACCOUNT_API_PATHS.wechatLogin,
        method: 'POST',
        body,
      })
      return mapSessionResult(response, 'wechat')
    },

    async createQqOAuthTransaction(input) {
      const body: ServerOperationBody<'createQqOAuthTransaction'> = {
        codeChallenge: requireValue(input.codeChallenge, 'QQ 登录安全校验没有准备好。'),
        purpose: input.purpose,
      }
      return requestClient.request<ServerOperationResponse<'createQqOAuthTransaction'>>({
        path: ACCOUNT_API_PATHS.qqTransactions,
        method: 'POST',
        body,
      })
    },

    async exchangeQqHandoff(input) {
      const body: ServerOperationBody<'exchangeQqHandoff'> = {
        handoffCode: requireValue(input.handoffCode, 'QQ 登录结果无效，请重新授权。'),
        codeVerifier: requireValue(input.codeVerifier, 'QQ 登录安全校验已过期，请重新授权。'),
      }
      const response = await requestClient.request<ServerOperationResponse<'exchangeQqHandoff'>>({
        path: ACCOUNT_API_PATHS.qqHandoffExchange,
        method: 'POST',
        credentials: 'include',
        body,
      })
      return mapSessionResult(response, 'qq')
    },

    async refreshQqSession() {
      const response = await requestClient.request<ServerOperationResponse<'refreshQqSession'>>({
        path: ACCOUNT_API_PATHS.refresh,
        method: 'POST',
        credentials: 'include',
      })
      return {
        accessToken: response.accessToken,
        expiresAt: Date.parse(response.accessTokenExpiresAt),
        sessionId: response.sessionId,
        provider: 'qq',
        account: mapProfile(response.account, 'qq'),
      }
    },

    async getCurrentAccount(accessToken) {
      const response = await requestClient.request<ServerOperationResponse<'getMyProfile'>>({
        path: ACCOUNT_API_PATHS.currentAccount,
        accessToken,
      })
      return mapProfile(response.account)
    },

    async updateNickname(accessToken, nickname, idempotencyKey) {
      const body: ServerOperationBody<'updateMyProfile'> = { nickname: requireNickname(nickname) }
      const response = await requestClient.request<ServerOperationResponse<'updateMyProfile'>>({
        path: ACCOUNT_API_PATHS.updateProfile,
        method: 'PATCH',
        accessToken,
        headers: { 'Idempotency-Key': idempotencyKey },
        body,
      })
      return mapProfile(response.account)
    },

    async uploadAvatar(accessToken, input) {
      if (!uploadClient)
        throw new AccountRepositoryError('configuration', '当前环境不支持上传头像。')
      let response: ServerOperationResponse<'uploadMyAvatar'>
      try {
        response = await uploadClient.upload({
          path: ACCOUNT_API_PATHS.avatar,
          filePath: requireValue(input.filePath, '没有获取到所选的头像图片。'),
          fieldName: 'file',
          accessToken,
          headers: { 'Idempotency-Key': input.idempotencyKey },
        }) as ServerOperationResponse<'uploadMyAvatar'>
      }
      catch (error) {
        throw toAvatarUploadError(error)
      }
      return mapProfile(response.account, 'wechat')
    },

    async updatePhoneWithWechatCode(accessToken, input) {
      const body: ServerOperationBody<'bindMyWechatPhone'> = {
        phoneCode: requireValue(input.phoneCode, '没有获取到可用的微信手机号凭证。'),
        ...(input.loginCode ? { loginCode: requireValue(input.loginCode, '微信登录凭证无效。') } : {}),
      }
      const response = await requestClient.request<ServerOperationResponse<'bindMyWechatPhone'>>({
        path: ACCOUNT_API_PATHS.wechatPhone,
        method: 'PUT',
        accessToken,
        headers: { 'Idempotency-Key': input.idempotencyKey },
        body,
      })
      return mapProfile(response.account, 'wechat')
    },

    async createClosureRequest(input) {
      const body: ServerOperationBody<'createMyClosureRequest'> = {
        closureReauthToken: requireValue(input.closureReauthToken, '账户注销认证已过期，请重新验证。'),
        confirmed: true,
      }
      const response = await requestClient.request<ServerOperationResponse<'createMyClosureRequest'>>({
        path: ACCOUNT_API_PATHS.closureRequests,
        method: 'POST',
        headers: { 'Idempotency-Key': input.idempotencyKey },
        body,
      })
      return {
        closureRequestId: response.closureRequestId,
        scheduledCloseAt: response.scheduledCloseAt,
        status: 'pending',
      }
    },

    async cancelClosureRequest(input) {
      await requestClient.request<ServerOperationResponse<'cancelMyClosureRequest'>>({
        path: ACCOUNT_API_PATHS.cancelClosure(input.closureRequestId),
        method: 'POST',
        accessToken: input.closureActionToken,
        headers: { 'Idempotency-Key': input.idempotencyKey },
      })
    },

    async logout(accessToken) {
      await requestClient.request<ServerOperationResponse<'logoutClientSession'>>({
        path: ACCOUNT_API_PATHS.logout,
        method: 'POST',
        accessToken,
        credentials: 'include',
      })
    },

    async getUserAgreement() {
      const response = await requestClient.request<ServerOperationResponse<'getUserAgreement'>>({
        path: ACCOUNT_API_PATHS.userAgreement,
      })
      return mapUserAgreement(response.agreement)
    },

    async getUserAgreementStatus(accessToken) {
      const response = await requestClient.request<ServerOperationResponse<'getMyProfile'>>({
        path: ACCOUNT_API_PATHS.currentAccount,
        accessToken,
      })
      return { ...response.userAgreement }
    },

    async acceptUserAgreement(accessToken, version) {
      const body: ServerOperationBody<'acceptUserAgreement'> = {
        version: requireValue(version, '没有获取到协议版本，请重新打开。'),
      }
      try {
        const response = await requestClient.request<ServerOperationResponse<'acceptUserAgreement'>>({
          path: ACCOUNT_API_PATHS.userAgreementAcceptance,
          method: 'PUT',
          accessToken,
          body,
        })
        return { ...response.userAgreement }
      }
      catch (error) {
        const currentVersion = outdatedVersionOf(error)
        if (currentVersion !== undefined)
          throw new UserAgreementOutdatedError(currentVersion)
        throw error
      }
    },
  }
}

function mapUserAgreement(agreement: ServerOperationResponse<'getUserAgreement'>['agreement']): UserAgreementDocument {
  return {
    version: agreement.version,
    effectiveDate: agreement.effectiveDate,
    title: agreement.title,
    preamble: [...agreement.preamble],
    sections: agreement.sections.map(section => ({ title: section.title, paragraphs: [...section.paragraphs] })),
  }
}

/** Mock agreement for fixture runs; never shown with the remote data source. */
export const FIXTURE_USER_AGREEMENT: UserAgreementDocument = Object.freeze({
  version: '2026-11-27',
  effectiveDate: '2026-11-27',
  title: '用户服务协议',
  preamble: ['这是本地 Mock 协议正文，仅用于测试和界面检查。'],
  sections: [
    { title: '一、服务内容', paragraphs: ['Mock 章节正文。'] },
    { title: '二、联系我们', paragraphs: ['Mock 章节正文。'] },
  ],
}) as UserAgreementDocument

export function createFixtureAccountRepository(options: { now?: () => number } = {}): AccountRepository {
  const now = options.now ?? Date.now
  let profile: AccountProfile = {
    id: 'fixture-wechat-account',
    displayName: ACCOUNT_FIXTURE_DEFAULT_DISPLAY_NAME,
    avatarUrl: ACCOUNT_FIXTURE_DEFAULT_AVATAR_URL,
    maskedPhone: null,
    provider: 'wechat',
    status: 'active',
  }
  let revoked = false
  let acceptedUserAgreementVersion: string | null = null

  function userAgreementStatus(): UserAgreementStatus {
    return {
      currentVersion: FIXTURE_USER_AGREEMENT.version,
      acceptedVersion: acceptedUserAgreementVersion,
      acceptanceRequired: acceptedUserAgreementVersion !== FIXTURE_USER_AGREEMENT.version,
    }
  }

  function session(provider: 'wechat' | 'qq'): AccountSession {
    revoked = false
    profile = { ...profile, provider }
    return {
      accessToken: `fixture-${provider}-access-token`,
      expiresAt: now() + 7 * 24 * 60 * 60 * 1_000,
      sessionId: `fixture-${provider}-session`,
      provider,
      account: { ...profile },
    }
  }

  return {
    async loginWithWechat(code, purpose = 'login', _client, options) {
      requireValue(code, '无法获取有效的微信登录凭证。')
      if (purpose === 'login' && options?.acceptedUserAgreementVersion === FIXTURE_USER_AGREEMENT.version)
        acceptedUserAgreementVersion = FIXTURE_USER_AGREEMENT.version
      if (purpose === 'account-closure') {
        if (profile.status === 'closurePending') {
          return {
            type: 'closure-action',
            action: {
              account: { ...profile },
              closureActionToken: 'fixture-closure-action',
              closureRequestId: 'fixture-closure-request',
              expiresAt: now() + 10 * 60 * 1_000,
              scheduledCloseAt: new Date(now() + 7 * 24 * 60 * 60 * 1_000).toISOString(),
            },
          }
        }
        return {
          type: 'closure-reauth',
          account: { ...profile },
          closureReauthToken: 'fixture-closure-reauth',
          expiresAt: now() + 10 * 60 * 1_000,
        }
      }
      return { type: 'session', session: session('wechat') }
    },
    async createQqOAuthTransaction() {
      return { authorizationUrl: '/pages/account/oauth-callback?handoffCode=fixture-handoff', expiresAt: now() + 10 * 60 * 1_000 }
    },
    async exchangeQqHandoff() {
      return { type: 'session', session: session('qq') }
    },
    async refreshQqSession() {
      return session('qq')
    },
    async getCurrentAccount() {
      if (revoked)
        throw new AccountRepositoryError('unauthorized', '本地演示会话已失效。')
      return { ...profile }
    },
    async updateNickname(_accessToken, nickname) {
      profile = { ...profile, displayName: requireNickname(nickname) }
      return { ...profile }
    },
    async uploadAvatar(_accessToken, input) {
      // Local simulation: shows the chosen temporary file; nothing is stored in the cloud.
      profile = { ...profile, avatarUrl: requireValue(input.filePath, '没有获取到所选的头像图片。') }
      return { ...profile }
    },
    async updatePhoneWithWechatCode(_accessToken, input) {
      requireValue(input.phoneCode, '没有获取到可用的微信手机号凭证。')
      profile = { ...profile, maskedPhone: '138****8000' }
      return { ...profile }
    },
    async createClosureRequest() {
      profile = { ...profile, status: 'closurePending' }
      return {
        closureRequestId: 'fixture-closure-request',
        scheduledCloseAt: new Date(now() + 7 * 24 * 60 * 60 * 1_000).toISOString(),
        status: 'pending',
      }
    },
    async cancelClosureRequest() {
      profile = { ...profile, status: 'active' }
    },
    async logout() {
      revoked = true
    },
    async getUserAgreement() {
      return mapUserAgreement(FIXTURE_USER_AGREEMENT)
    },
    async getUserAgreementStatus() {
      if (revoked)
        throw new AccountRepositoryError('unauthorized', '本地演示会话已失效。')
      return userAgreementStatus()
    },
    async acceptUserAgreement(_accessToken, version) {
      if (version !== FIXTURE_USER_AGREEMENT.version)
        throw new UserAgreementOutdatedError(FIXTURE_USER_AGREEMENT.version)
      acceptedUserAgreementVersion = version
      return userAgreementStatus()
    },
  }
}
