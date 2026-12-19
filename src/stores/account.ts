import type { QqOAuthAdapter } from '@/adapters/qq-oauth'
import type { WechatLoginCodeProvider } from '@/adapters/wechat-login'
import type { WechatPrivacyAdapter } from '@/adapters/wechat-privacy'
import type { AccountRuntimeConfig } from '@/config/account-runtime'
import type { AccountRepository } from '@/repositories/account'
import type { AccountLogoutIntentStorage } from '@/services/account-logout-intent'
import type { AccountSessionStorage } from '@/services/account-session-storage'
import type { AcquisitionSourceProvider } from '@/services/acquisition-source'
import type { ClientContextProvider } from '@/services/client-context'
import type {
  AccountAction,
  AccountClosureAction,
  AccountClosureRequest,
  AccountFailure,
  AccountSession,
  AccountSessionConfirmation,
  AccountSessionResult,
  UserAgreementDocument,
  UserAgreementGate,
  UserAgreementStatus,
} from '@/types/account'
import { computed, readonly, ref } from 'vue'
import { createQqOAuthAdapter } from '@/adapters/qq-oauth'
import { createFixtureWechatLoginCodeProvider, createUniWechatLoginCodeProvider } from '@/adapters/wechat-login'
import { createWechatPrivacyAdapter } from '@/adapters/wechat-privacy'
import { createHttpFileUploadClient } from '@/api/file-upload'
import { createHttpRequestClient } from '@/api/request'
import { accountRuntimeConfig } from '@/config/account-runtime'
import { initialAccountState, isAccountSessionUsable, reduceAccountState, toAccountFailure } from '@/domain/account'
import { createFixtureAccountRepository, createRemoteAccountRepository, UserAgreementOutdatedError } from '@/repositories/account'
import { createAccountLogoutIntentStorage } from '@/services/account-logout-intent'
import { createAccountSessionStorage } from '@/services/account-session-storage'
import { createAcquisitionSourceProvider } from '@/services/acquisition-source'
import { createClientContextProvider } from '@/services/client-context'

export interface AccountStoreDependencies {
  repository: AccountRepository
  sessionStorage: AccountSessionStorage
  logoutIntentStorage: AccountLogoutIntentStorage
  wechatLoginCodeProvider: WechatLoginCodeProvider
  clientContext: ClientContextProvider
  acquisitionSource?: AcquisitionSourceProvider
  qqOAuth: QqOAuthAdapter
  runtimeConfig: AccountRuntimeConfig
  platform: 'h5' | 'mp-weixin'
  privacy?: WechatPrivacyAdapter
}

function detectPlatform(): AccountStoreDependencies['platform'] {
  let platform: AccountStoreDependencies['platform'] = 'mp-weixin'
  // #ifdef H5
  platform = 'h5'
  // #endif
  return platform
}

const AVATAR_UPLOAD_TIMEOUT_MS = 30_000

function createDefaultDependencies(): AccountStoreDependencies {
  const fixture = accountRuntimeConfig.backendMode === 'fixture'
  const platform = detectPlatform()
  return {
    repository: fixture
      ? createFixtureAccountRepository()
      : createRemoteAccountRepository({
          requestClient: createHttpRequestClient({
            baseUrl: accountRuntimeConfig.apiBaseUrl,
            timeoutMs: accountRuntimeConfig.apiTimeoutMs,
          }),
          uploadClient: createHttpFileUploadClient({
            baseUrl: accountRuntimeConfig.apiBaseUrl,
            timeoutMs: Math.max(accountRuntimeConfig.apiTimeoutMs, AVATAR_UPLOAD_TIMEOUT_MS),
          }),
        }),
    sessionStorage: createAccountSessionStorage(undefined, {
      backendMode: accountRuntimeConfig.backendMode,
      apiBaseUrl: accountRuntimeConfig.apiBaseUrl,
    }),
    logoutIntentStorage: createAccountLogoutIntentStorage(undefined, fixture ? undefined : accountRuntimeConfig.apiBaseUrl),
    wechatLoginCodeProvider: fixture
      ? createFixtureWechatLoginCodeProvider()
      : createUniWechatLoginCodeProvider(),
    clientContext: createClientContextProvider(),
    acquisitionSource: createAcquisitionSourceProvider(),
    qqOAuth: createQqOAuthAdapter(),
    privacy: platform === 'mp-weixin' ? createWechatPrivacyAdapter() : undefined,
    runtimeConfig: accountRuntimeConfig,
    platform,
  }
}

function operationFailure(kind: AccountFailure['kind'], message: string): AccountFailure {
  return { kind, message }
}

function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export function createAccountStore(dependencies: AccountStoreDependencies) {
  const mutableState = ref({ ...initialAccountState })
  const privacyRequired = ref(false)
  const sessionConfirmation = ref<AccountSessionConfirmation>('checking')
  const reloginPromptPending = ref(false)
  const closureRequest = ref<AccountClosureRequest | null>(null)
  const closureAction = ref<AccountClosureAction | null>(null)
  let sessionRevision = 0
  let initializePromise: Promise<void> | null = null
  let confirmationPromise: Promise<void> | null = null
  let authenticationPromise: Promise<AccountSession> | null = null
  let refreshPromise: Promise<AccountSession> | null = null
  let mutationPromise: Promise<AccountSession> | null = null
  // A network failure may hide a stored upload, so retrying the same file keeps its key.
  let pendingAvatarUpload: { filePath: string, idempotencyKey: string } | null = null
  const userAgreement = ref<UserAgreementGate>({ status: 'unknown' })
  const userAgreementDocument = ref<UserAgreementDocument | null>(null)
  let userAgreementSessionId: string | null = null
  let userAgreementRevision = 0
  let userAgreementDocumentPromise: Promise<UserAgreementDocument> | null = null

  const state = readonly(mutableState)
  const status = computed(() => mutableState.value.status)
  const session = computed(() => mutableState.value.session)
  const currentAccount = computed(() => mutableState.value.session?.account ?? closureAction.value?.account ?? null)
  const error = computed(() => mutableState.value.error)
  const isAuthenticated = computed(() => mutableState.value.session !== null)
  const isBusy = computed(() => ['restoring', 'authenticating', 'signing-out'].includes(mutableState.value.status) || mutationPromise !== null)
  const isFixture = dependencies.runtimeConfig.backendMode === 'fixture'
  const isH5 = dependencies.platform === 'h5'

  function dispatch(action: AccountAction) {
    mutableState.value = reduceAccountState(mutableState.value, action)
  }

  function clearStoredSession(): AccountFailure | null {
    try {
      dependencies.sessionStorage.clear()
      return null
    }
    catch (error) {
      return toAccountFailure(error, '无法清除本地账户会话。')
    }
  }

  function persistSession(nextSession: AccountSession) {
    if (nextSession.provider === 'wechat')
      dependencies.sessionStorage.write(nextSession)
    else
      dependencies.sessionStorage.clear()
  }

  function acceptSession(nextSession: AccountSession) {
    sessionRevision++
    persistSession(nextSession)
    closureAction.value = null
    reloginPromptPending.value = false
    dispatch({ type: 'AUTH_SUCCEEDED', session: nextSession })
    sessionConfirmation.value = 'confirmed'
    if (userAgreementSessionId !== nextSession.sessionId)
      void checkUserAgreement(nextSession)
    return nextSession
  }

  function applyUserAgreementStatus(status: UserAgreementStatus) {
    userAgreement.value = status.acceptanceRequired
      ? { status: 'required', kind: status.acceptedVersion ? 'updated' : 'first', version: status.currentVersion }
      : { status: 'accepted' }
  }

  function resetUserAgreement() {
    userAgreementRevision++
    userAgreementSessionId = null
    userAgreement.value = { status: 'unknown' }
  }

  /**
   * Reads, once per session, whether the current User Agreement still needs acceptance (ADR 0041).
   * A failed read never blocks the learner; the next session checks again.
   */
  async function checkUserAgreement(current: AccountSession) {
    const revision = ++userAgreementRevision
    userAgreementSessionId = current.sessionId
    userAgreement.value = { status: 'checking' }
    try {
      const status = await dependencies.repository.getUserAgreementStatus(current.accessToken)
      if (revision === userAgreementRevision)
        applyUserAgreementStatus(status)
    }
    catch (error) {
      if (revision !== userAgreementRevision)
        return
      userAgreement.value = { status: 'unavailable' }
      if (toAccountFailure(error).kind === 'unauthorized' && session.value?.sessionId === current.sessionId)
        invalidateSession(error)
    }
  }

  /** The current agreement text; a failed read is retried on the next call. */
  function loadUserAgreement(options: { force?: boolean } = {}): Promise<UserAgreementDocument> {
    if (userAgreementDocument.value && !options.force)
      return Promise.resolve(userAgreementDocument.value)
    userAgreementDocumentPromise ??= dependencies.repository.getUserAgreement()
      .then(document => userAgreementDocument.value = document)
      .finally(() => userAgreementDocumentPromise = null)
    return userAgreementDocumentPromise
  }

  /**
   * Accepts the version the consent dialog shows. When a newer version shipped meanwhile, the gate
   * moves to it and the learner is asked again instead of agreeing to text they did not see.
   */
  async function acceptUserAgreement(): Promise<void> {
    const gate = userAgreement.value
    if (gate.status !== 'required')
      return
    const current = requireSession()
    const revision = userAgreementRevision
    try {
      const status = await dependencies.repository.acceptUserAgreement(current.accessToken, gate.version)
      if (revision === userAgreementRevision)
        applyUserAgreementStatus(status)
    }
    catch (error) {
      if (error instanceof UserAgreementOutdatedError) {
        userAgreementDocument.value = null
        if (revision === userAgreementRevision) {
          userAgreement.value = error.currentVersion
            ? { status: 'required', kind: 'updated', version: error.currentVersion }
            : gate
          if (!error.currentVersion)
            await checkUserAgreement(current)
        }
      }
      else if (toAccountFailure(error).kind === 'unauthorized' && session.value?.sessionId === current.sessionId) {
        invalidateSession(error)
      }
      throw error
    }
  }

  async function initialize(): Promise<void> {
    if (initializePromise)
      return initializePromise
    if (mutableState.value.status !== 'idle')
      return

    initializePromise = (async () => {
      dispatch({ type: 'RESTORE_STARTED' })
      if (isH5) {
        if (isFixture) {
          clearStoredSession()
          dispatch({ type: 'RESTORE_EMPTY' })
          sessionConfirmation.value = 'not-required'
          return
        }
        try {
          acceptSession(await dependencies.repository.refreshQqSession())
        }
        catch {
          clearStoredSession()
          dispatch({ type: 'RESTORE_EMPTY' })
          sessionConfirmation.value = 'not-required'
        }
        return
      }

      let storedSession: AccountSession | null = null
      try {
        storedSession = dependencies.sessionStorage.read()
      }
      catch (storageError) {
        dispatch({ type: 'RESTORE_FAILED', error: toAccountFailure(storageError, '无法恢复账户会话。') })
        sessionConfirmation.value = 'not-required'
        return
      }
      if (!storedSession) {
        dispatch({ type: 'RESTORE_EMPTY' })
        sessionConfirmation.value = 'not-required'
        return
      }
      sessionConfirmation.value = 'checking'
      dispatch({ type: 'RESTORE_SUCCEEDED', session: storedSession })
      const restoringRevision = sessionRevision
      // Refresh the pending-consent flag for the explicit sign-in sheet; it never blocks a restore.
      await canAutoLogin()
      try {
        const account = await dependencies.repository.getCurrentAccount(storedSession.accessToken)
        if (restoringRevision !== sessionRevision)
          return
        acceptSession({ ...storedSession, account })
      }
      catch (restoreError) {
        if (restoringRevision !== sessionRevision)
          return
        const failure = toAccountFailure(restoreError, '无法刷新账户资料。')
        if (failure.kind === 'unauthorized') {
          invalidateSession(failure)
          return
        }
        dispatch({ type: 'RESTORE_FAILED', error: failure, cachedSession: storedSession })
        sessionConfirmation.value = 'unavailable'
      }
    })().finally(() => initializePromise = null)

    return initializePromise
  }

  function requireSession(): AccountSession {
    const current = mutableState.value.session
    if (current && isAccountSessionUsable(current))
      return current
    if (current)
      invalidateSession()
    const failure = operationFailure('unauthorized', '请先登录正式账户。')
    dispatch({ type: 'AUTH_FAILED', error: failure })
    throw failure
  }

  function authenticate(
    operation: () => Promise<AccountSessionResult>,
    options: { globalFailure?: boolean } = {},
  ): Promise<AccountSession> {
    if (authenticationPromise)
      return authenticationPromise
    dispatch({ type: 'AUTH_STARTED' })
    authenticationPromise = operation()
      .then((result) => {
        if (result.type !== 'session') {
          const failure = operationFailure('validation', '本次认证不能建立普通登录会话。')
          if (options.globalFailure)
            markSessionUnavailable(failure)
          throw failure
        }
        return acceptSession(result.session)
      })
      .catch((operationError) => {
        if (options.globalFailure && sessionConfirmation.value !== 'unavailable')
          markSessionUnavailable(operationError)
        else if (sessionConfirmation.value !== 'unavailable')
          dispatch({ type: 'AUTH_FAILED', error: toAccountFailure(operationError) })
        throw operationError
      })
      .finally(() => authenticationPromise = null)
    return authenticationPromise
  }

  function loginWithWechat(options: { explicit?: boolean, acceptedUserAgreementVersion?: string } = {}): Promise<AccountSession> {
    const usesGlobalGate = !options.explicit
    return authenticate(async () => {
      if (usesGlobalGate)
        sessionConfirmation.value = 'checking'
      // wx.login is not a privacy API (ADR 0039): silent sign-in never waits for consent. The explicit
      // sheet asks the learner to agree, so only that path confirms consent with WeChat first.
      if (options.explicit) {
        if (dependencies.privacy)
          await dependencies.privacy.authorize()
        privacyRequired.value = false
        dependencies.logoutIntentStorage.clearWechatExplicitLogout()
      }
      const code = await dependencies.wechatLoginCodeProvider.getCode()
      const acceptedUserAgreementVersion = options.explicit ? options.acceptedUserAgreementVersion : undefined
      // The server keeps the source only when this sign-in creates the account (Server ADR 0103).
      const acquisition = dependencies.acquisitionSource?.get()
      return dependencies.repository.loginWithWechat(
        code,
        'login',
        dependencies.clientContext.get(),
        acceptedUserAgreementVersion || acquisition
          ? {
              ...(acceptedUserAgreementVersion ? { acceptedUserAgreementVersion } : {}),
              ...(acquisition ? { acquisition } : {}),
            }
          : undefined,
      )
    }, { globalFailure: usesGlobalGate })
  }

  function invalidateSession(error: unknown = operationFailure('unauthorized', '登录已失效，请重新登录。')) {
    sessionRevision++
    closureAction.value = null
    closureRequest.value = null
    resetUserAgreement()
    const storageFailure = clearStoredSession()
    sessionConfirmation.value = 'expired'
    reloginPromptPending.value = true
    dispatch({ type: 'LOGGED_OUT', error: storageFailure ?? toAccountFailure(error, '登录已失效，请重新登录。') })
  }

  /** A signed-out page asks "我的" to open the login sheet once it is shown. */
  function requestLoginPrompt() {
    if (!session.value)
      reloginPromptPending.value = true
  }

  function consumeReloginPrompt() {
    if (!reloginPromptPending.value)
      return false
    reloginPromptPending.value = false
    if (sessionConfirmation.value === 'expired')
      sessionConfirmation.value = 'not-required'
    return true
  }

  function markSessionUnavailable(error: unknown) {
    const current = mutableState.value.session
    const failure = toAccountFailure(error, '暂时无法确认账户会话。')
    if (current)
      dispatch({ type: 'RESTORE_FAILED', error: failure, cachedSession: current })
    else
      dispatch({ type: 'AUTH_FAILED', error: failure })
    sessionConfirmation.value = 'unavailable'
  }

  function retrySessionConfirmation(): Promise<void> {
    if (confirmationPromise)
      return confirmationPromise
    const current = mutableState.value.session
    if (!current)
      return Promise.resolve()

    confirmationPromise = (async () => {
      sessionConfirmation.value = 'checking'
      try {
        const account = await dependencies.repository.getCurrentAccount(current.accessToken)
        if (mutableState.value.session?.sessionId !== current.sessionId)
          return
        acceptSession({ ...current, account })
      }
      catch (error) {
        if (mutableState.value.session?.sessionId === current.sessionId) {
          const failure = toAccountFailure(error, '暂时无法确认账户会话。')
          if (failure.kind === 'unauthorized')
            invalidateSession(failure)
          else
            markSessionUnavailable(failure)
        }
        throw error
      }
    })().finally(() => confirmationPromise = null)
    return confirmationPromise
  }

  /**
   * Silent sign-in only stops after an explicit logout. `privacyRequired` records whether WeChat
   * consent is still pending, so the explicit sign-in sheet can use the host agreement button;
   * privacy APIs (avatar, phone) ask for consent when they are used.
   */
  async function canAutoLogin() {
    privacyRequired.value = Boolean(dependencies.privacy && !await dependencies.privacy.canAutoLogin())
    return !dependencies.logoutIntentStorage.hasWechatExplicitLogout()
  }

  async function ensureUsableSession() {
    // An outage must be resolved by a server response, not by the local clock.
    if (sessionConfirmation.value === 'unavailable')
      return
    if (session.value && !isAccountSessionUsable(session.value))
      invalidateSession()
  }

  /** Raises the official WeChat consent dialog ahead of the nickname input, which never asks itself. */
  async function requestPrivacyAuthorization(): Promise<boolean> {
    if (!dependencies.privacy)
      return true
    try {
      await dependencies.privacy.authorize()
      privacyRequired.value = false
      return true
    }
    catch {
      return false
    }
  }

  function openPrivacyContract() {
    return (dependencies.privacy ?? createWechatPrivacyAdapter()).openContract()
  }

  function refreshQqSession(): Promise<AccountSession> {
    if (refreshPromise)
      return refreshPromise
    refreshPromise = dependencies.repository.refreshQqSession()
      .then(acceptSession)
      .finally(() => refreshPromise = null)
    return refreshPromise
  }

  async function startQqOAuth(purpose: 'login' | 'account-closure' = 'login'): Promise<void> {
    if (!isH5)
      throw operationFailure('configuration', 'QQ 登录仅在 H5 使用。')
    const pkce = await dependencies.qqOAuth.createPkceTransaction()
    const transaction = await dependencies.repository.createQqOAuthTransaction({ codeChallenge: pkce.codeChallenge, purpose })
    dependencies.qqOAuth.rememberVerifier(pkce.codeVerifier)
    dependencies.qqOAuth.redirectToAuthorization(transaction.authorizationUrl)
  }

  async function completeQqOAuthCallback(handoffCode = dependencies.qqOAuth.readHandoffCode()): Promise<AccountSessionResult> {
    dependencies.qqOAuth.clearCallbackUrl()
    const codeVerifier = dependencies.qqOAuth.takeVerifier()
    if (!handoffCode || !codeVerifier)
      throw operationFailure('validation', 'QQ 登录结果已过期，请重新授权。')
    const result = await dependencies.repository.exchangeQqHandoff({ handoffCode, codeVerifier })
    if (result.type === 'session')
      acceptSession(result.session)
    else if (result.type === 'closure-action')
      closureAction.value = result.action
    return result
  }

  function mutateAccount(operation: (session: AccountSession) => Promise<AccountSession['account']>): Promise<AccountSession> {
    if (mutationPromise)
      return Promise.reject(operationFailure('busy', '另一项账户操作正在进行，请稍后再试。'))
    const current = requireSession()
    mutationPromise = (async () => {
      if (dependencies.privacy)
        await dependencies.privacy.authorize()
      privacyRequired.value = false
      const updated = await operation(current)
      if (session.value?.sessionId !== current.sessionId)
        throw operationFailure('busy', '账户已切换，请重新操作。')
      return updated
    })()
      .then(account => acceptSession({ ...current, account }))
      .catch((operationError) => {
        const failure = toAccountFailure(operationError)
        if (failure.kind === 'unauthorized' && session.value?.sessionId === current.sessionId)
          invalidateSession(failure)
        else
          dispatch({ type: 'AUTH_FAILED', error: failure })
        throw operationError
      })
      .finally(() => mutationPromise = null)
    return mutationPromise
  }

  function updateNickname(nickname: string): Promise<AccountSession> {
    return mutateAccount(current => dependencies.repository.updateNickname(current.accessToken, nickname, createId()))
  }

  function uploadAvatar(filePath: string): Promise<AccountSession> {
    return mutateAccount(async (current) => {
      const attempt = pendingAvatarUpload?.filePath === filePath
        ? pendingAvatarUpload
        : { filePath, idempotencyKey: createId() }
      pendingAvatarUpload = attempt
      try {
        const account = await dependencies.repository.uploadAvatar(current.accessToken, attempt)
        pendingAvatarUpload = null
        return account
      }
      catch (error) {
        if (toAccountFailure(error).kind !== 'network')
          pendingAvatarUpload = null
        throw error
      }
    })
  }

  function updatePhoneWithWechatCode(phoneCode: string): Promise<AccountSession> {
    return mutateAccount(async (current) => {
      try {
        return await dependencies.repository.updatePhoneWithWechatCode(current.accessToken, { phoneCode, idempotencyKey: createId() })
      }
      catch (error) {
        if (toAccountFailure(error).code !== 'PHONE_REAUTH_REQUIRED')
          throw error
        const loginCode = await dependencies.wechatLoginCodeProvider.getCode()
        return dependencies.repository.updatePhoneWithWechatCode(current.accessToken, { phoneCode, loginCode, idempotencyKey: createId() })
      }
    })
  }

  async function createClosureRequest(): Promise<AccountClosureRequest | null> {
    const current = requireSession()
    if (current.provider === 'qq') {
      await startQqOAuth('account-closure')
      return null
    }
    const code = await dependencies.wechatLoginCodeProvider.getCode()
    const result = await dependencies.repository.loginWithWechat(
      code,
      'account-closure',
      dependencies.clientContext.get(),
    )
    if (result.type !== 'closure-reauth')
      throw operationFailure('invalid-response', '账户认证没有完成，请重试。')
    closureRequest.value = await dependencies.repository.createClosureRequest({
      closureReauthToken: result.closureReauthToken,
      idempotencyKey: createId(),
    })
    acceptSession({ ...current, account: { ...current.account, status: 'closurePending' } })
    return closureRequest.value
  }

  async function reauthenticateForClosure(): Promise<void> {
    const current = requireSession()
    if (current.provider === 'qq') {
      await startQqOAuth('account-closure')
      return
    }
    const code = await dependencies.wechatLoginCodeProvider.getCode()
    const result = await dependencies.repository.loginWithWechat(
      code,
      'account-closure',
      dependencies.clientContext.get(),
    )
    if (result.type !== 'closure-action')
      throw operationFailure('invalid-response', '账户认证没有完成，请重试。')
    closureAction.value = result.action
  }

  async function finishQqClosureRequest(closureReauthToken: string): Promise<AccountClosureRequest> {
    closureRequest.value = await dependencies.repository.createClosureRequest({ closureReauthToken, idempotencyKey: createId() })
    const current = requireSession()
    acceptSession({ ...current, account: { ...current.account, status: 'closurePending' } })
    return closureRequest.value
  }

  async function cancelClosureRequest(): Promise<void> {
    const current = requireSession()
    const action = closureAction.value
    if (!action)
      throw operationFailure('unauthorized', '请先重新认证，再取消注销。')
    await dependencies.repository.cancelClosureRequest({
      closureRequestId: action.closureRequestId,
      closureActionToken: action.closureActionToken,
      idempotencyKey: createId(),
    })
    closureAction.value = null
    closureRequest.value = null
    acceptSession({ ...current, account: { ...current.account, status: 'active' } })
  }

  async function refreshCurrentAccount() {
    const current = requireSession()
    const account = await dependencies.repository.getCurrentAccount(current.accessToken)
    acceptSession({ ...current, account })
    return account
  }

  async function logout(): Promise<void> {
    const current = mutableState.value.session
    dispatch({ type: 'LOGOUT_STARTED' })
    let failure: AccountFailure | null = null
    if (current) {
      try {
        await dependencies.repository.logout(current.accessToken)
      }
      catch (error) {
        failure = toAccountFailure(error, '已退出本机登录，其他设备上的登录状态可能仍然有效。')
      }
      if (current.provider === 'wechat')
        dependencies.logoutIntentStorage.markWechatExplicitLogout()
    }
    const storageFailure = clearStoredSession()
    closureAction.value = null
    closureRequest.value = null
    reloginPromptPending.value = false
    resetUserAgreement()
    dispatch({ type: 'LOGGED_OUT', error: storageFailure ?? failure ?? undefined })
    sessionConfirmation.value = 'not-required'
  }

  return {
    state,
    status,
    session,
    currentAccount,
    error,
    sessionConfirmation: readonly(sessionConfirmation),
    reloginPromptPending: readonly(reloginPromptPending),
    closureRequest: readonly(closureRequest),
    closureAction: readonly(closureAction),
    isAuthenticated,
    isBusy,
    isFixture,
    isH5,
    initialize,
    loginWithWechat,
    canAutoLogin,
    ensureUsableSession,
    retrySessionConfirmation,
    markSessionUnavailable,
    invalidateSession,
    consumeReloginPrompt,
    requestLoginPrompt,
    openPrivacyContract,
    requestPrivacyAuthorization,
    privacyRequired: readonly(privacyRequired),
    userAgreement: readonly(userAgreement),
    userAgreementDocument: readonly(userAgreementDocument),
    loadUserAgreement,
    acceptUserAgreement,
    refreshQqSession,
    startQqOAuth,
    completeQqOAuthCallback,
    refreshCurrentAccount,
    updateNickname,
    uploadAvatar,
    updatePhoneWithWechatCode,
    createClosureRequest,
    reauthenticateForClosure,
    finishQqClosureRequest,
    cancelClosureRequest,
    logout,
    clearError: () => dispatch({ type: 'CLEAR_ERROR' }),
    hasWechatExplicitLogout: dependencies.logoutIntentStorage.hasWechatExplicitLogout,
  }
}

let accountStoreSingleton: ReturnType<typeof createAccountStore> | undefined

export function useAccountStore() {
  accountStoreSingleton ??= createAccountStore(createDefaultDependencies())
  return accountStoreSingleton
}

export function resetAccountStoreForTests() {
  accountStoreSingleton = undefined
}
