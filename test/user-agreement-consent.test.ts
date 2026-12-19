import type { AccountRuntimeConfig } from '../src/config/account-runtime'
import type { AccountStorageAdapter } from '../src/services/account-session-storage'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createFixtureWechatLoginCodeProvider } from '../src/adapters/wechat-login'
import { HttpRequestError } from '../src/api/request'
import { useUserAgreementConsent } from '../src/composables/useUserAgreementConsent'
import {
  createFixtureAccountRepository,
  createRemoteAccountRepository,
  FIXTURE_USER_AGREEMENT,
  UserAgreementOutdatedError,
} from '../src/repositories/account'
import { createAccountSessionStorage } from '../src/services/account-session-storage'
import { createAccountStore } from '../src/stores/account'

const runtimeConfig: AccountRuntimeConfig = {
  mockProviderEnabled: true,
  backendMode: 'fixture',
  apiBaseUrl: '',
  apiTimeoutMs: 10_000,
  fixtureNotice: 'LOCAL ACCOUNT FIXTURE — NOT A PRODUCTION BACKEND',
}

function setup() {
  let stored: unknown
  const adapter: AccountStorageAdapter = {
    getStorageSync: () => stored,
    setStorageSync: (_key, value) => stored = value,
    removeStorageSync: () => stored = undefined,
  }
  let explicitLogout = false
  const repository = createFixtureAccountRepository()
  const store = createAccountStore({
    repository,
    sessionStorage: createAccountSessionStorage(adapter),
    logoutIntentStorage: {
      hasWechatExplicitLogout: () => explicitLogout,
      markWechatExplicitLogout: () => explicitLogout = true,
      clearWechatExplicitLogout: () => explicitLogout = false,
    },
    wechatLoginCodeProvider: createFixtureWechatLoginCodeProvider(),
    clientContext: {
      get: () => ({ instanceId: 'client-instance-0001', runtime: 'devtools', platform: 'macos', appVersion: '1.0.0' } as const),
    },
    qqOAuth: {
      createPkceTransaction: async () => ({ codeVerifier: 'verifier', codeChallenge: 'challenge' }),
      rememberVerifier: vi.fn(),
      takeVerifier: () => 'verifier',
      redirectToAuthorization: vi.fn(),
      readHandoffCode: () => 'handoff',
      clearCallbackUrl: vi.fn(),
    },
    runtimeConfig,
    platform: 'mp-weixin',
  })
  return { store, repository }
}

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('user agreement consent gate (ADR 0041)', () => {
  it('asks a new account after silent sign-in and stops asking once accepted', async () => {
    const { store, repository } = setup()
    const status = vi.spyOn(repository, 'getUserAgreementStatus')
    await store.initialize()
    await store.loginWithWechat()
    await settle()
    expect(store.userAgreement.value).toEqual({ status: 'required', kind: 'first', version: FIXTURE_USER_AGREEMENT.version })

    await store.acceptUserAgreement()
    expect(store.userAgreement.value).toEqual({ status: 'accepted' })

    // Profile updates keep the session, so the agreement is not read again.
    await store.updateNickname('新的昵称')
    await settle()
    expect(status).toHaveBeenCalledOnce()
  })

  it('asks again for a revision, and moves to a version that shipped while the dialog was open', async () => {
    const { store, repository } = setup()
    vi.spyOn(repository, 'getUserAgreementStatus').mockResolvedValue({
      currentVersion: '2027-03-01',
      acceptedVersion: '2026-11-27',
      acceptanceRequired: true,
    })
    vi.spyOn(repository, 'acceptUserAgreement').mockRejectedValueOnce(new UserAgreementOutdatedError('2027-04-01'))
    await store.initialize()
    await store.loginWithWechat()
    await settle()
    expect(store.userAgreement.value).toEqual({ status: 'required', kind: 'updated', version: '2027-03-01' })

    await expect(store.acceptUserAgreement()).rejects.toBeInstanceOf(UserAgreementOutdatedError)
    expect(store.userAgreement.value).toEqual({ status: 'required', kind: 'updated', version: '2027-04-01' })
  })

  it('never blocks when the status cannot be read, and resets on logout', async () => {
    const { store, repository } = setup()
    vi.spyOn(repository, 'getUserAgreementStatus').mockRejectedValueOnce(new HttpRequestError({ kind: 'network', message: 'offline' }))
    await store.initialize()
    await store.loginWithWechat()
    await settle()
    expect(store.userAgreement.value).toEqual({ status: 'unavailable' })

    await store.logout()
    expect(store.userAgreement.value).toEqual({ status: 'unknown' })
  })

  it('treats the version ticked in the login sheet as accepted', async () => {
    const { store } = setup()
    await store.initialize()
    await store.loginWithWechat({ explicit: true, acceptedUserAgreementVersion: FIXTURE_USER_AGREEMENT.version })
    await settle()
    expect(store.userAgreement.value).toEqual({ status: 'accepted' })
  })
})

describe('user agreement consent dialog', () => {
  function consent(overrides: { accept?: () => Promise<void>, exit?: () => Promise<boolean>, needsPrivacy?: boolean } = {}) {
    const userAgreement = ref({ status: 'required', kind: 'updated', version: '2027-03-01' } as const)
    const calls: string[] = []
    const privacyRequired = ref(overrides.needsPrivacy ?? false)
    const account = {
      userAgreement,
      privacyRequired,
      requestPrivacyAuthorization: vi.fn(async () => {
        calls.push('privacy')
        privacyRequired.value = false
        return true
      }),
      acceptUserAgreement: vi.fn(async () => {
        calls.push('agreement')
        await (overrides.accept ?? (async () => {}))()
      }),
      openPrivacyContract: vi.fn(async () => {}),
    }
    const exit = vi.fn(overrides.exit ?? (async () => true))
    const navigate = vi.fn()
    return { dialog: useUserAgreementConsent({ account: account as never, exit, navigate }), account, exit, navigate, calls }
  }

  it('covers the WeChat Privacy Guideline with the same 同意 when WeChat still needs it', async () => {
    const pending = consent({ needsPrivacy: true })
    expect(pending.dialog.needsPrivacy.value).toBe(true)
    await pending.dialog.agree()
    expect(pending.calls).toEqual(['privacy', 'agreement'])
    expect(pending.dialog.needsPrivacy.value).toBe(false)

    const granted = consent()
    await granted.dialog.agree()
    expect(granted.calls).toEqual(['agreement'])
  })

  it('closes the mini program on decline and stays when it cannot', async () => {
    const declined = consent()
    await declined.dialog.decline()
    expect(declined.exit).toHaveBeenCalledOnce()
    expect(declined.dialog.error.value).toBe('')

    const stuck = consent({ exit: async () => false })
    await stuck.dialog.decline()
    expect(stuck.dialog.error.value).toBe('同意用户服务协议后才能继续使用。')
  })

  it('explains an outdated version and a failed save without leaving the dialog', async () => {
    const outdated = consent({ accept: async () => {
      throw new UserAgreementOutdatedError('2027-04-01')
    } })
    await outdated.dialog.agree()
    expect(outdated.dialog.error.value).toBe('协议刚刚更新，请阅读最新版本后再确认。')
    expect(outdated.dialog.required.value).toBe(true)

    const offline = consent({ accept: async () => {
      throw new HttpRequestError({ kind: 'network', message: 'host detail' })
    } })
    await offline.dialog.agree()
    expect(offline.dialog.error.value).not.toContain('host detail')
    expect(offline.dialog.error.value).not.toBe('')
  })

  it('opens the agreement page and is exempt there', () => {
    const { dialog, navigate } = consent()
    dialog.readAgreement()
    expect(navigate).toHaveBeenCalledWith('/pages/agreement/index')
    const exempt = useUserAgreementConsent({ exempt: () => true, account: consent().account as never })
    expect(exempt.required.value).toBe(false)
  })
})

describe('remote user agreement repository', () => {
  it('maps the outdated-version conflict and sends the login version only for sign-in', async () => {
    const request = vi.fn()
    const repository = createRemoteAccountRepository({ requestClient: { request } as never })
    request.mockRejectedValueOnce(new HttpRequestError({
      kind: 'conflict' as never,
      statusCode: 409,
      code: 'USER_AGREEMENT_VERSION_OUTDATED',
      message: 'server message',
      response: { details: { currentVersion: '2027-04-01' } },
    }))
    await expect(repository.acceptUserAgreement('token', '2027-03-01')).rejects.toMatchObject({
      name: 'UserAgreementOutdatedError',
      currentVersion: '2027-04-01',
    })

    request.mockResolvedValue({
      purpose: 'accountClosure',
      account: { accountId: 'a', status: 'active', nickname: 'n', avatar: { type: 'preset', presetId: 'p', url: 'https://example.com/a.webp' } },
      closureReauthToken: 'r',
      expiresAt: '2026-11-28T00:00:00.000Z',
    })
    await repository.loginWithWechat('wx-code', 'account-closure', undefined, { acceptedUserAgreementVersion: '2026-11-27' })
    expect(request.mock.calls.at(-1)?.[0].body).not.toHaveProperty('acceptedUserAgreementVersion')
  })
})
