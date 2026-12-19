import type { HttpRequestClient } from '@/api/request'
import type {
  LearningDataFacade,
  LearningRemoteRequest,
  LearningRemoteTransport,
} from '@/data/learning'
import type { useAccountStore } from '@/stores/account'
import { watch } from 'vue'
import { createHttpRequestClient, HttpRequestError } from '@/api/request'
import { accountRuntimeConfig } from '@/config/account-runtime'
import {
  createRemoteLearningRepository,
  useLearningData,
} from '@/data/learning'
import { useAccountStore as getAccountStore } from '@/stores/account'

type AccountStore = ReturnType<typeof useAccountStore>
type ActiveLearningSource = 'unbound' | 'fixture' | 'authenticated'

export class AccountLoginRequiredError extends Error {
  readonly kind = 'unauthorized' as const
  readonly code: 'LOGIN_REQUIRED' | 'SESSION_EXPIRED'
  constructor(expired = false) {
    super(expired ? '登录已失效，请重新登录。' : '请先登录账户。')
    this.code = expired ? 'SESSION_EXPIRED' : 'LOGIN_REQUIRED'
  }
}

export interface ApplicationCoordinatorDependencies {
  account: AccountStore
  learning: LearningDataFacade
  backendMode: 'fixture' | 'remote'
  platform: 'h5' | 'mp-weixin'
  now?: () => number
  retryIntervalMs?: number
  createRequestClient: () => HttpRequestClient
  createAuthenticatedRepository: (transport: LearningRemoteTransport) => ReturnType<typeof createRemoteLearningRepository>
}

function withQuery(path: string, query?: Record<string, string>): string {
  if (!query || Object.keys(query).length === 0)
    return path
  const search = Object.entries(query)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&')
  return `${path}?${search}`
}

export function createSessionAwareLearningTransport(options: {
  client: HttpRequestClient
  account?: AccountStore
}): LearningRemoteTransport {
  const owner = options.account?.currentAccount.value?.id
  const requireOwner = () => {
    if (options.account && options.account.currentAccount.value?.id !== owner)
      throw new AccountLoginRequiredError()
  }
  return {
    async request<Response>(request: LearningRemoteRequest): Promise<Response> {
      const startedSession = options.account?.session.value
      const send = () => {
        requireOwner()
        return options.client.request<Response>({
          path: withQuery(request.path, request.query),
          method: request.method,
          body: request.body,
          headers: request.headers,
          accessToken: options.account?.session.value?.accessToken,
          credentials: options.account?.session.value?.provider === 'qq' ? 'include' : 'omit',
        })
      }
      try {
        return await send()
      }
      catch (error) {
        if (!options.account || !(error instanceof HttpRequestError) || error.statusCode !== 401)
          throw error
        if (options.account.session.value?.sessionId !== startedSession?.sessionId)
          throw error
        const provider = options.account.session.value?.provider
        if (provider === 'wechat') {
          options.account.invalidateSession(error)
          throw new AccountLoginRequiredError(true)
        }
        else if (provider === 'qq') {
          await options.account.refreshQqSession()
        }
        else {
          throw error
        }
        return send()
      }
    },
  }
}

export function createApplicationCoordinator(dependencies: ApplicationCoordinatorDependencies) {
  let activeSource: ActiveLearningSource = 'unbound'
  let bootstrapPromise: Promise<void> | null = null
  let switchPromise: Promise<void> | null = null
  let boundAccountId: string | null = null
  let lastLoginAttempt = Number.NEGATIVE_INFINITY
  let lastLoginError: unknown = new AccountLoginRequiredError()
  const now = dependencies.now ?? Date.now
  const interval = dependencies.retryIntervalMs ?? 30_000
  const stop = watch(() => dependencies.account.currentAccount.value?.id, () => {
    activeSource = 'unbound'
    boundAccountId = null
    dependencies.learning.clear()
  }, { flush: 'sync' })

  async function activateAuthenticated(): Promise<void> {
    if (switchPromise)
      return switchPromise
    switchPromise = (async () => {
      if (!dependencies.account.isAuthenticated.value)
        throw new Error('请先登录正式账户。')
      if (dependencies.backendMode === 'fixture') {
        activeSource = 'fixture'
        return
      }
      const accountId = dependencies.account.currentAccount.value?.id ?? null
      if (activeSource === 'authenticated' && boundAccountId === accountId)
        return
      const transport = createSessionAwareLearningTransport({ client: dependencies.createRequestClient(), account: dependencies.account })
      await dependencies.learning.replaceRepository(dependencies.createAuthenticatedRepository(transport), { refresh: false })
      boundAccountId = accountId
      activeSource = 'authenticated'
    })().finally(() => switchPromise = null)
    return switchPromise
  }

  async function bootstrap(options: { force?: boolean, retrySessionConfirmation?: boolean } = {}): Promise<void> {
    if (bootstrapPromise)
      return bootstrapPromise
    bootstrapPromise = (async () => {
      await dependencies.account.initialize()
      await dependencies.account.ensureUsableSession()
      if (dependencies.account.sessionConfirmation.value === 'expired')
        throw new AccountLoginRequiredError(true)
      if (dependencies.account.sessionConfirmation.value === 'unavailable') {
        if (options.force || options.retrySessionConfirmation)
          await dependencies.account.retrySessionConfirmation()
        else
          throw dependencies.account.error.value ?? new Error('暂时无法确认账户会话。')
      }
      if (dependencies.platform === 'mp-weixin' && !await dependencies.account.canAutoLogin())
        throw new AccountLoginRequiredError()
      if (dependencies.platform === 'mp-weixin' && !dependencies.account.isAuthenticated.value) {
        if (!options.force && now() - lastLoginAttempt < interval)
          throw lastLoginError
        lastLoginAttempt = now()
        try {
          await dependencies.account.loginWithWechat()
        }
        catch (error) {
          lastLoginError = error
          throw error
        }
      }
      if (!dependencies.account.isAuthenticated.value)
        throw new AccountLoginRequiredError()
      if (dependencies.account.sessionConfirmation.value === 'unavailable')
        throw dependencies.account.error.value ?? new Error('暂时无法确认账户会话。')
      await activateAuthenticated()
    })().finally(() => bootstrapPromise = null)
    return bootstrapPromise
  }

  return {
    bootstrap,
    activateAuthenticated,
    dispose: stop,
    getActiveSource: () => activeSource,
  }
}

function detectPlatform(): ApplicationCoordinatorDependencies['platform'] {
  let platform: ApplicationCoordinatorDependencies['platform'] = 'mp-weixin'
  // #ifdef H5
  platform = 'h5'
  // #endif
  return platform
}

function defaultCoordinator() {
  const account = getAccountStore()
  return createApplicationCoordinator({
    account,
    learning: useLearningData(),
    backendMode: accountRuntimeConfig.backendMode,
    platform: detectPlatform(),
    createRequestClient: () => createHttpRequestClient({
      baseUrl: accountRuntimeConfig.apiBaseUrl,
      timeoutMs: accountRuntimeConfig.apiTimeoutMs,
    }),
    createAuthenticatedRepository: transport => createRemoteLearningRepository(transport, {
      authenticated: true,
      goalPersistence: typeof uni !== 'undefined' && account.currentAccount.value?.id
        ? { accountId: account.currentAccount.value.id, storage: uni }
        : undefined,
    }),
  })
}

let coordinatorSingleton: ReturnType<typeof createApplicationCoordinator> | null = null

function useApplicationCoordinator() {
  coordinatorSingleton ??= defaultCoordinator()
  return coordinatorSingleton
}

export function bootstrapApplication(options?: { force?: boolean, retrySessionConfirmation?: boolean }) {
  return useApplicationCoordinator().bootstrap(options)
}

/** Whether learning reads now reach the signed-in account's source, not the pre-login placeholder. */
export function isLearningSourceBound() {
  return useApplicationCoordinator().getActiveSource() !== 'unbound'
}

export function activateLearningForAuthenticatedAccount() {
  return useApplicationCoordinator().activateAuthenticated()
}

export function resetApplicationCoordinatorForTests() {
  coordinatorSingleton?.dispose()
  coordinatorSingleton = null
}
