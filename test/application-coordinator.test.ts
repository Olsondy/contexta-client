import type { AccountRuntimeConfig } from '../src/config/account-runtime'
import type { AccountStorageAdapter } from '../src/services/account-session-storage'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { createFixtureLearningRepository, createLearningDataFacade } from '../src/data/learning'
import { createFixtureAccountRepository } from '../src/repositories/account'
import { createAccountSessionStorage } from '../src/services/account-session-storage'
import { createApplicationCoordinator, createSessionAwareLearningTransport } from '../src/services/application-bootstrap'
import { createAccountStore } from '../src/stores/account'

function runtimeConfig(): AccountRuntimeConfig {
  return {
    mockProviderEnabled: false,
    backendMode: 'remote',
    apiBaseUrl: 'https://api.example.com',
    apiTimeoutMs: 10_000,
    fixtureNotice: null,
  }
}

function createStore(options: { platform: 'h5' | 'mp-weixin', explicitLogout?: boolean, loginUnavailable?: () => boolean, consentRequired?: boolean }) {
  let stored: unknown
  const storageAdapter: AccountStorageAdapter = {
    getStorageSync: () => stored,
    setStorageSync: (_key, value) => stored = value,
    removeStorageSync: () => stored = undefined,
  }
  const getCode = vi.fn(async () => 'wechat-code')
  const authorize = vi.fn(async () => {})
  const repository = createFixtureAccountRepository()
  const getCurrentAccount = vi.fn(repository.getCurrentAccount)
  const sessionStorage = createAccountSessionStorage(storageAdapter)
  return {
    getCode,
    authorize,
    getCurrentAccount,
    sessionStorage,
    store: createAccountStore({
      repository: options.platform === 'h5'
        ? { ...repository, refreshQqSession: async () => { throw new Error('no refresh cookie') } }
        : {
            ...repository,
            getCurrentAccount,
            loginWithWechat: async (code, purpose) => {
              if (options.loginUnavailable?.())
                throw new HttpRequestError({ kind: 'network', message: 'Service unavailable' })
              return repository.loginWithWechat(code, purpose)
            },
          },
      sessionStorage,
      logoutIntentStorage: {
        hasWechatExplicitLogout: () => options.explicitLogout === true,
        markWechatExplicitLogout: vi.fn(),
        clearWechatExplicitLogout: vi.fn(),
      },
      wechatLoginCodeProvider: { getCode },
      clientContext: {
        get: () => ({
          instanceId: 'client-instance-0001',
          runtime: 'devtools',
          platform: 'macos',
          appVersion: '1.0.0',
        }),
      },
      qqOAuth: {
        createPkceTransaction: async () => ({ codeVerifier: 'verifier', codeChallenge: 'challenge' }),
        rememberVerifier: vi.fn(),
        takeVerifier: () => null,
        redirectToAuthorization: vi.fn(),
        readHandoffCode: () => null,
        clearCallbackUrl: vi.fn(),
      },
      privacy: options.consentRequired ? { canAutoLogin: async () => false, authorize, openContract: vi.fn() } : undefined,
      runtimeConfig: runtimeConfig(),
      platform: options.platform,
    }),
  }
}

describe('application coordinator', () => {
  it('silently authenticates WeChat then switches the complete learning facade to remote', async () => {
    const { store, getCode } = createStore({ platform: 'mp-weixin' })
    const learning = createLearningDataFacade({ repository: createFixtureLearningRepository() })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository({ activeWordbookId: 'toefl' }),
    })

    await coordinator.bootstrap()
    expect(learning.getSnapshot().ready).toBe(false)
    expect(getCode).toHaveBeenCalledOnce()
    expect(store.session.value?.provider).toBe('wechat')
    expect(coordinator.getActiveSource()).toBe('authenticated')
    await learning.loadLearning()
    expect(learning.getSnapshot().activeWordbookId).toBe('toefl')
  })

  it('can retry a failed first WeChat login without loading unauthenticated or mock data', async () => {
    let unavailable = true
    const { store } = createStore({ platform: 'mp-weixin', loginUnavailable: () => unavailable })
    const initial = createFixtureLearningRepository()
    const initialRead = vi.spyOn(initial, 'listWordTracks')
    const learning = createLearningDataFacade({ repository: initial })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository({ activeWordbookId: 'toefl' }),
    })
    await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
    expect(store.isAuthenticated.value).toBe(false)
    expect(store.sessionConfirmation.value).toBe('unavailable')
    expect(learning.getSnapshot()).toMatchObject({ ready: false, wordTracks: [] })
    expect(initialRead).not.toHaveBeenCalled()
    unavailable = false
    await coordinator.bootstrap({ force: true })
    expect(store.sessionConfirmation.value).toBe('confirmed')
    await learning.loadLearning()
    expect(store.isAuthenticated.value).toBe(true)
    expect(learning.getSnapshot()).toMatchObject({ ready: true, activeWordbookId: 'toefl' })
  })

  it('keeps authentication on a learning outage and can retry without mock fallback', async () => {
    const { store, getCode } = createStore({ platform: 'mp-weixin' })
    const initialRepository = createFixtureLearningRepository()
    const initialRead = vi.spyOn(initialRepository, 'listWordTracks')
    const learning = createLearningDataFacade({ repository: initialRepository })
    const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl' })
    const tracks = await repository.listWordTracks()
    vi.spyOn(repository, 'listWordTracks')
      .mockRejectedValueOnce(new HttpRequestError({ kind: 'network', message: 'Service unavailable' }))
      .mockResolvedValue(tracks)
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => repository,
    })
    await coordinator.bootstrap()
    await expect(learning.loadLearning()).rejects.toMatchObject({ kind: 'network' })
    expect(store.isAuthenticated.value).toBe(true)
    expect(learning.getSnapshot()).toMatchObject({ ready: false, wordTracks: [] })
    expect(initialRead).not.toHaveBeenCalled()
    await coordinator.bootstrap()
    await learning.loadLearning()
    expect(getCode).toHaveBeenCalledOnce()
    expect(learning.getSnapshot()).toMatchObject({ ready: true, activeWordbookId: 'toefl' })
  })

  it('keeps a global session failure stable until an explicit retry', async () => {
    let time = 0
    let unavailable = true
    const { store, getCode } = createStore({ platform: 'mp-weixin', loginUnavailable: () => unavailable })
    const learning = createLearningDataFacade({ repository: createFixtureLearningRepository() })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      now: () => time,
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository(),
    })
    await Promise.all([coordinator.bootstrap().catch(() => {}), coordinator.bootstrap().catch(() => {})])
    expect(getCode).toHaveBeenCalledOnce()
    time = 10_000
    await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
    expect(getCode).toHaveBeenCalledOnce()
    time = 30_000
    await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
    expect(getCode).toHaveBeenCalledOnce()
    unavailable = false
    await coordinator.bootstrap({ force: true })
    expect(getCode).toHaveBeenCalledTimes(2)
  })

  it('keeps the outage gate across throttled foreground retries and opens it only after login succeeds', async () => {
    let time = 0
    let unavailable = true
    const { store, getCode } = createStore({ platform: 'mp-weixin', loginUnavailable: () => unavailable })
    const learning = createLearningDataFacade({ repository: createFixtureLearningRepository() })
    const createAuthenticatedRepository = vi.fn(() => createFixtureLearningRepository())
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      now: () => time,
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository,
    })

    await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
    for (const retryTime of [10_000, 20_000, 30_000, 40_000, 60_000]) {
      time = retryTime
      await expect(coordinator.bootstrap({ retrySessionConfirmation: true })).rejects.toMatchObject({ kind: 'network' })
      expect(store.sessionConfirmation.value).toBe('unavailable')
      await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
      expect(store.sessionConfirmation.value).toBe('unavailable')
      expect(store.reloginPromptPending.value).toBe(false)
    }
    expect(getCode).toHaveBeenCalledTimes(3)
    expect(createAuthenticatedRepository).not.toHaveBeenCalled()
    expect(learning.getSnapshot().ready).toBe(false)

    unavailable = false
    time = 90_000
    await coordinator.bootstrap({ retrySessionConfirmation: true })
    expect(store.sessionConfirmation.value).toBe('confirmed')
    expect(createAuthenticatedRepository).toHaveBeenCalledOnce()
    coordinator.dispose()
  })

  it('preserves an unavailable cached session past local expiry until the server confirms a 401', async () => {
    const { store, getCode, getCurrentAccount, sessionStorage } = createStore({ platform: 'mp-weixin' })
    const result = await createFixtureAccountRepository().loginWithWechat('test-code')
    if (result.type !== 'session')
      throw new Error('Expected a session')
    const cached = { ...result.session, sessionId: 'formal-session', expiresAt: Date.now() + 60_000 }
    sessionStorage.write(cached)
    const createAuthenticatedRepository = vi.fn(() => createFixtureLearningRepository())
    const coordinator = createApplicationCoordinator({
      account: store,
      learning: createLearningDataFacade({ repository: createFixtureLearningRepository() }),
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository,
    })
    getCurrentAccount.mockRejectedValue(new HttpRequestError({ kind: 'network', message: 'Unavailable' }))
    await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })

    vi.useFakeTimers()
    try {
      for (const time of [cached.expiresAt - 29_000, cached.expiresAt + 10_000]) {
        vi.setSystemTime(time)
        await expect(coordinator.bootstrap()).rejects.toMatchObject({ kind: 'network' })
        await expect(coordinator.bootstrap({ retrySessionConfirmation: true })).rejects.toMatchObject({ kind: 'network' })
        expect(store.sessionConfirmation.value).toBe('unavailable')
        expect(store.session.value).toEqual(cached)
        expect(store.reloginPromptPending.value).toBe(false)
      }
      expect(createAuthenticatedRepository).not.toHaveBeenCalled()
      expect(getCode).not.toHaveBeenCalled()

      getCurrentAccount.mockRejectedValue(new HttpRequestError({ kind: 'unauthorized', statusCode: 401, message: 'Expired' }))
      await expect(coordinator.bootstrap({ retrySessionConfirmation: true })).rejects.toMatchObject({ statusCode: 401 })
      expect(store.sessionConfirmation.value).toBe('expired')
      expect(store.session.value).toBeNull()
      expect(store.reloginPromptPending.value).toBe(true)
    }
    finally {
      vi.useRealTimers()
      coordinator.dispose()
    }
  })

  it('signs in silently while WeChat privacy consent is still pending (ADR 0039)', async () => {
    const { store, getCode, authorize } = createStore({ platform: 'mp-weixin', consentRequired: true })
    const learning = createLearningDataFacade({ repository: createFixtureLearningRepository() })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository(),
    })
    await coordinator.bootstrap()
    expect(getCode).toHaveBeenCalledOnce()
    expect(authorize).not.toHaveBeenCalled()
    expect(store.isAuthenticated.value).toBe(true)
    // Still pending, so a later explicit sign-in sheet would use the host agreement button.
    expect(store.privacyRequired.value).toBe(true)
    expect(coordinator.getActiveSource()).toBe('authenticated')
  })

  it('restores a stored session while WeChat privacy consent is still pending', async () => {
    const { store, getCurrentAccount, sessionStorage } = createStore({ platform: 'mp-weixin', consentRequired: true })
    const result = await createFixtureAccountRepository().loginWithWechat('test-code')
    if (result.type !== 'session')
      throw new Error('Expected a session')
    sessionStorage.write({ ...result.session, sessionId: 'formal-session', expiresAt: Date.now() + 3_600_000 })
    await store.initialize()
    expect(getCurrentAccount).toHaveBeenCalledOnce()
    expect(store.isAuthenticated.value).toBe(true)
    expect(store.sessionConfirmation.value).toBe('confirmed')
  })

  it('keeps identity on network failure and requires manual relogin after a 401', async () => {
    const { store, getCode } = createStore({ platform: 'mp-weixin' })
    await store.loginWithWechat({ explicit: true })
    const request = vi.fn().mockRejectedValue(new HttpRequestError({ kind: 'network', message: 'Unavailable' }))
    const transport = createSessionAwareLearningTransport({ account: store, client: { request } })
    await expect(transport.request({ method: 'GET', path: '/api/v1/me/bookmarks' })).rejects.toMatchObject({ kind: 'network' })
    expect(store.isAuthenticated.value).toBe(true)
    request.mockRejectedValue(new HttpRequestError({ kind: 'unauthorized', statusCode: 401, message: 'Expired' }))
    await expect(transport.request({ method: 'GET', path: '/api/v1/me/bookmarks' })).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
    expect(store.isAuthenticated.value).toBe(false)
    expect(store.sessionConfirmation.value).toBe('expired')
    expect(store.reloginPromptPending.value).toBe(true)
    const coordinator = createApplicationCoordinator({
      account: store,
      learning: createLearningDataFacade({ repository: createFixtureLearningRepository() }),
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository(),
    })
    await expect(coordinator.bootstrap()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
    expect(getCode).toHaveBeenCalledOnce()
  })

  it('requires H5 login when no QQ refresh Cookie is available', async () => {
    const { store } = createStore({ platform: 'h5' })
    const learning = createLearningDataFacade({ repository: createFixtureLearningRepository() })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'h5',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository(),
    })

    await expect(coordinator.bootstrap()).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' })
    expect(store.session.value).toBeNull()
    expect(store.status.value).toBe('unauthenticated')
    expect(coordinator.getActiveSource()).toBe('unbound')
    expect(learning.getSnapshot()).toMatchObject({ ready: false, wordTracks: [] })
  })

  it('honors explicit WeChat logout instead of immediately logging back in', async () => {
    const { store, getCode } = createStore({ platform: 'mp-weixin', explicitLogout: true })
    const coordinator = createApplicationCoordinator({
      account: store,
      learning: createLearningDataFacade({ repository: createFixtureLearningRepository() }),
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository(),
    })

    await expect(coordinator.bootstrap()).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' })
    expect(getCode).not.toHaveBeenCalled()
  })
})

it('does not let an old account transport send follow-up reports after logout', async () => {
  const { store } = createStore({ platform: 'mp-weixin' })
  await store.loginWithWechat({ explicit: true })
  const request = vi.fn().mockResolvedValue({})
  const transport = createSessionAwareLearningTransport({ account: store, client: { request } })
  await transport.request({ method: 'GET', path: '/api/v1/me/goal-plan' })
  await store.logout()
  await expect(transport.request({ method: 'POST', path: '/api/v1/me/practice-intervals' })).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' })
  expect(request).toHaveBeenCalledOnce()
})
