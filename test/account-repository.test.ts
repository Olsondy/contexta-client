import type { HttpRequestClient, HttpRequestOptions } from '../src/api/request'
import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_API_PATHS,
  ACCOUNT_FIXTURE_DEFAULT_AVATAR_URL,
  ACCOUNT_FIXTURE_DEFAULT_DISPLAY_NAME,
  createFixtureAccountRepository,
  createRemoteAccountRepository,
} from '../src/repositories/account'

function account() {
  return {
    accountId: 'account-1',
    nickname: 'Contexta_User',
    avatar: { type: 'preset', presetId: 'preset-1', url: 'https://cdn.example/avatar.webp' },
    status: 'active',
  } as const
}

describe('remote account repository', () => {
  it('maps WeChat login without leaking platform secrets or inventing SMS fields', async () => {
    const calls: HttpRequestOptions[] = []
    const requestClient: HttpRequestClient = {
      async request<T>(options: HttpRequestOptions) {
        calls.push(options)
        return {
          requestId: 'request-1',
          purpose: 'login',
          sessionId: 'session-1',
          accessToken: 'access-token',
          accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          account: account(),
        } as T
      },
    }
    const client = {
      instanceId: 'client-instance-0001',
      runtime: 'devtools',
      platform: 'macos',
      appVersion: '1.0.0',
    } as const
    const result = await createRemoteAccountRepository({ requestClient }).loginWithWechat(
      'one-time-code',
      'login',
      client,
    )

    expect(result).toMatchObject({ type: 'session', session: { provider: 'wechat', sessionId: 'session-1' } })
    expect(calls[0]).toEqual(expect.objectContaining({
      path: ACCOUNT_API_PATHS.wechatLogin,
      method: 'POST',
      body: { code: 'one-time-code', purpose: 'login', client },
    }))
    expect(JSON.stringify(calls[0])).not.toMatch(/appSecret|sms|phone/i)
  })

  it('sends the acquisition source only with sign-in, not account closure', async () => {
    const calls: HttpRequestOptions[] = []
    const requestClient: HttpRequestClient = {
      async request<T>(options: HttpRequestOptions) {
        calls.push(options)
        return {
          requestId: 'request-1',
          purpose: 'login',
          sessionId: 'session-1',
          accessToken: 'access-token',
          accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          account: account(),
        } as T
      },
    }
    const repository = createRemoteAccountRepository({ requestClient })
    const acquisition = { scene: 1047, channel: 'xhs' }
    await repository.loginWithWechat('login-code', 'login', undefined, { acquisition })
    await repository.loginWithWechat('closure-code', 'account-closure', undefined, { acquisition }).catch(() => undefined)

    expect(calls[0]?.body).toEqual({ code: 'login-code', purpose: 'login', acquisition })
    expect(calls[1]?.body).toEqual({ code: 'closure-code', purpose: 'account-closure' })
  })

  it('uses Cookie credentials only for QQ handoff and refresh', async () => {
    const calls: HttpRequestOptions[] = []
    const requestClient: HttpRequestClient = {
      async request<T>(options: HttpRequestOptions) {
        calls.push(options)
        return {
          requestId: 'request-1',
          purpose: 'login',
          sessionId: 'qq-session',
          accessToken: 'qq-access',
          accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          account: account(),
        } as T
      },
    }
    const repository = createRemoteAccountRepository({ requestClient })
    await repository.exchangeQqHandoff({ handoffCode: 'handoff', codeVerifier: 'verifier' })
    await repository.refreshQqSession()

    expect(calls).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ACCOUNT_API_PATHS.qqHandoffExchange, credentials: 'include' }),
      expect.objectContaining({ path: ACCOUNT_API_PATHS.refresh, credentials: 'include' }),
    ]))
  })
})

describe('account fixture contract', () => {
  it('supports stable preset profile, WeChat phone proof and two-step closure', async () => {
    const repository = createFixtureAccountRepository()
    const login = await repository.loginWithWechat('fixture-code')
    expect(login).toMatchObject({
      type: 'session',
      session: { account: { displayName: ACCOUNT_FIXTURE_DEFAULT_DISPLAY_NAME, avatarUrl: ACCOUNT_FIXTURE_DEFAULT_AVATAR_URL } },
    })
    if (login.type !== 'session')
      throw new Error('fixture login failed')

    const phone = await repository.updatePhoneWithWechatCode(login.session.accessToken, {
      phoneCode: 'phone-code',
      idempotencyKey: 'phone-1',
    })
    const reauth = await repository.loginWithWechat('fresh-code', 'account-closure')
    if (reauth.type !== 'closure-reauth')
      throw new Error('fixture closure reauth failed')
    const closure = await repository.createClosureRequest({
      closureReauthToken: reauth.closureReauthToken,
      idempotencyKey: 'closure-1',
    })

    expect(phone.maskedPhone).toBe('138****8000')
    expect(closure.status).toBe('pending')
  })
})
