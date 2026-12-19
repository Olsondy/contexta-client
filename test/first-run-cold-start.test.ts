import type { AccountStorageAdapter } from '../src/services/account-session-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import { createFixtureLearningRepository, createLearningDataFacade } from '../src/data/learning'
import { createFixtureAccountRepository } from '../src/repositories/account'
import { createAccountSessionStorage } from '../src/services/account-session-storage'
import { createApplicationCoordinator } from '../src/services/application-bootstrap'
import { createAccountStore } from '../src/stores/account'

const state = vi.hoisted(() => ({
  learning: null as unknown,
  coordinator: null as unknown as { bootstrap: (options?: object) => Promise<void>, getActiveSource: () => string },
  store: null as unknown,
}))
vi.mock('@/data/learning', async original => ({ ...(await original<object>()), useLearningData: () => state.learning }))
vi.mock('@/stores/account', async original => ({ ...(await original<object>()), useAccountStore: () => state.store }))
vi.mock('@/services/application-bootstrap', async original => ({
  ...(await original<object>()),
  bootstrapApplication: (options?: object) => state.coordinator.bootstrap(options),
  isLearningSourceBound: () => state.coordinator.getActiveSource() !== 'unbound',
}))

function createStore(stored?: unknown) {
  let value = stored
  const storage: AccountStorageAdapter = {
    getStorageSync: () => value,
    setStorageSync: (_key, next) => value = next,
    removeStorageSync: () => value = undefined,
  }
  return createAccountStore({
    repository: createFixtureAccountRepository(),
    sessionStorage: createAccountSessionStorage(storage),
    logoutIntentStorage: { hasWechatExplicitLogout: () => false, markWechatExplicitLogout: vi.fn(), clearWechatExplicitLogout: vi.fn() },
    wechatLoginCodeProvider: { getCode: async () => 'wechat-code' },
    clientContext: { get: () => ({ instanceId: 'client-instance-0001', runtime: 'device', platform: 'ios', appVersion: '1.0.0' }) },
    qqOAuth: { createPkceTransaction: async () => ({ codeVerifier: 'v', codeChallenge: 'c' }), rememberVerifier: vi.fn(), takeVerifier: () => null, redirectToAuthorization: vi.fn(), readHandoffCode: () => null, clearCallbackUrl: vi.fn() },
    runtimeConfig: { mockProviderEnabled: false, backendMode: 'remote', apiBaseUrl: 'https://api.example.com', apiTimeoutMs: 10_000, fixtureNotice: null },
    platform: 'mp-weixin',
  })
}

describe('cold start into a required questionnaire', () => {
  const navigate = vi.fn()
  beforeEach(() => {
    vi.resetModules()
    navigate.mockReset().mockImplementation((options: { success?: () => void }) => options.success?.())
    // The device saw the old onboarding long ago.
    vi.stubGlobal('uni', { getStorageSync: () => true, setStorageSync: () => {}, navigateTo: navigate })
  })

  it.each([
    ['intro ends first', 0],
    ['intro ends late', 50],
  ])('opens onboarding with the seen marker set (%s)', async (_label, introDelay) => {
    const placeholder = createFixtureLearningRepository()
    delete placeholder.goalPlan
    const learning = createLearningDataFacade({ repository: placeholder })
    const store = createStore()
    const coordinator = createApplicationCoordinator({
      account: store,
      learning,
      backendMode: 'remote',
      platform: 'mp-weixin',
      createRequestClient: () => ({ request: async <T>() => ({}) as T }),
      createAuthenticatedRepository: () => createFixtureLearningRepository({ activeWordbookId: 'toefl' }),
    })
    Object.assign(state, { learning, coordinator, store })
    const { checkFirstRunEntry, isFirstRunDeciding, releaseFirstRunGate } = await import('@/services/first-run-entry')
    const { finishBrandIntro } = await import('@/services/brand-intro')
    // AppShell: ask once the session is confirmed.
    watch(() => [store.sessionConfirmation.value, store.currentAccount.value?.id], () => {
      const id = store.currentAccount.value?.id
      if (store.sessionConfirmation.value === 'confirmed' && id)
        checkFirstRunEntry(id)
    })
    setTimeout(finishBrandIntro, introDelay)
    // Learning page: bootstrap and load at the same time.
    await coordinator.bootstrap({ force: true })
    await learning.loadLearning()
    await vi.waitFor(() => expect(navigate).toHaveBeenCalled(), { timeout: 500 })
    expect(navigate.mock.calls[0][0].url).toBe('/pages/onboarding/index')
    // The learning page stays covered while onboarding slides in, until it shows again.
    expect(isFirstRunDeciding(store.currentAccount.value?.id)).toBe(true)
    releaseFirstRunGate(store.currentAccount.value!.id)
    expect(isFirstRunDeciding(store.currentAccount.value?.id)).toBe(false)
  })
})
