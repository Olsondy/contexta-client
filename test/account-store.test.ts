import type { UniUploadTransport } from '../src/api/file-upload'
import type { HttpRequestClient } from '../src/api/request'
import type { AccountRuntimeConfig } from '../src/config/account-runtime'
import type { AccountStorageAdapter } from '../src/services/account-session-storage'
import { describe, expect, it, vi } from 'vitest'
import { createFixtureWechatLoginCodeProvider } from '../src/adapters/wechat-login'
import { createHttpFileUploadClient } from '../src/api/file-upload'
import { HttpRequestError } from '../src/api/request'
import { createFixtureAccountRepository, createRemoteAccountRepository } from '../src/repositories/account'
import { createAccountSessionStorage } from '../src/services/account-session-storage'
import { createAccountStore } from '../src/stores/account'

function fixtureRuntimeConfig(): AccountRuntimeConfig {
  return {
    mockProviderEnabled: true,
    backendMode: 'fixture',
    apiBaseUrl: '',
    apiTimeoutMs: 10_000,
    fixtureNotice: 'LOCAL ACCOUNT FIXTURE — NOT A PRODUCTION BACKEND',
  }
}

function createMemoryStorage() {
  let value: unknown
  const adapter: AccountStorageAdapter = {
    getStorageSync: () => value,
    setStorageSync: (_key, nextValue) => value = nextValue,
    removeStorageSync: () => value = undefined,
  }
  return { storage: createAccountSessionStorage(adapter), readRaw: () => value }
}

function dependencies(platform: 'h5' | 'mp-weixin' = 'mp-weixin') {
  const memory = createMemoryStorage()
  let explicitLogout = false
  const repository = createFixtureAccountRepository()
  return {
    memory,
    repository,
    options: {
      repository,
      sessionStorage: memory.storage,
      logoutIntentStorage: {
        hasWechatExplicitLogout: () => explicitLogout,
        markWechatExplicitLogout: () => explicitLogout = true,
        clearWechatExplicitLogout: () => explicitLogout = false,
      },
      wechatLoginCodeProvider: createFixtureWechatLoginCodeProvider(),
      clientContext: {
        get: () => ({
          instanceId: 'client-instance-0001',
          runtime: 'devtools',
          platform: 'macos',
          appVersion: '1.0.0',
        } as const),
      },
      qqOAuth: {
        createPkceTransaction: async () => ({ codeVerifier: 'verifier', codeChallenge: 'challenge' }),
        rememberVerifier: vi.fn(),
        takeVerifier: () => 'verifier',
        redirectToAuthorization: vi.fn(),
        readHandoffCode: () => 'handoff',
        clearCallbackUrl: vi.fn(),
      },
      runtimeConfig: fixtureRuntimeConfig(),
      platform,
    } as const,
  }
}

describe('account store', () => {
  it('keeps fixture H5 unauthenticated until QQ authorization completes', async () => {
    const fixture = dependencies('h5')
    const store = createAccountStore(fixture.options)
    await store.initialize()
    expect(store.status.value).toBe('unauthenticated')
    expect(store.session.value).toBeNull()

    await store.completeQqOAuthCallback()
    expect(store.session.value?.provider).toBe('qq')
    expect(fixture.memory.readRaw()).toBeUndefined()
  })

  it('sends the launch acquisition source with silent sign-in', async () => {
    const fixture = dependencies()
    const loginWithWechat = vi.spyOn(fixture.repository, 'loginWithWechat')
    const store = createAccountStore({
      ...fixture.options,
      acquisitionSource: { get: () => ({ scene: 1047, channel: 'xhs' }) },
    })
    await store.initialize()
    await store.loginWithWechat()
    expect(loginWithWechat).toHaveBeenLastCalledWith(
      'fixture-wechat-login-code',
      'login',
      expect.anything(),
      { acquisition: { scene: 1047, channel: 'xhs' } },
    )
  })

  it('persists WeChat sessions and records explicit logout intent separately', async () => {
    const fixture = dependencies()
    const loginWithWechat = vi.spyOn(fixture.repository, 'loginWithWechat')
    const store = createAccountStore(fixture.options)
    await store.initialize()
    await store.loginWithWechat({ explicit: true })
    expect(loginWithWechat).toHaveBeenCalledWith('fixture-wechat-login-code', 'login', {
      instanceId: 'client-instance-0001',
      runtime: 'devtools',
      platform: 'macos',
      appVersion: '1.0.0',
    }, undefined)
    expect(fixture.memory.readRaw()).toContain('fixture-wechat-access-token')

    await store.logout()
    expect(store.session.value).toBeNull()
    expect(store.hasWechatExplicitLogout()).toBe(true)
  })

  it('keeps an explicit login failure inside the login surface', async () => {
    const fixture = dependencies()
    const store = createAccountStore({
      ...fixture.options,
      repository: {
        ...fixture.repository,
        loginWithWechat: async () => {
          throw new HttpRequestError({ kind: 'network', message: '暂时无法连接服务，请稍后重试。' })
        },
      },
    })

    await store.initialize()
    await expect(store.loginWithWechat({ explicit: true })).rejects.toMatchObject({ kind: 'network' })

    expect(store.sessionConfirmation.value).toBe('not-required')
    expect(store.isAuthenticated.value).toBe(false)
    expect(store.error.value?.kind).toBe('network')
  })

  it('keeps a formal cached WeChat session when the server is unavailable', async () => {
    const fixture = dependencies()
    const cached = await fixture.repository.loginWithWechat('test-code')
    if (cached.type !== 'session')
      throw new Error('Expected an active test session')
    const formalSession = { ...cached.session, sessionId: 'formal-session', account: { ...cached.session.account, id: 'formal-account' } }
    fixture.memory.storage.write(formalSession)
    let unavailable = true
    const store = createAccountStore({
      ...fixture.options,
      runtimeConfig: { ...fixture.options.runtimeConfig, backendMode: 'remote', mockProviderEnabled: false, apiBaseUrl: 'https://api.example.com' },
      repository: {
        ...fixture.repository,
        getCurrentAccount: async (accessToken) => {
          if (unavailable)
            throw new HttpRequestError({ kind: 'network', message: '暂时无法连接服务，请稍后重试。' })
          return fixture.repository.getCurrentAccount(accessToken)
        },
      },
    })
    await store.initialize()
    expect(store.isAuthenticated.value).toBe(true)
    expect(store.sessionConfirmation.value).toBe('unavailable')
    expect(store.session.value).toEqual(formalSession)
    expect(store.error.value?.kind).toBe('network')
    expect(fixture.memory.storage.read()).toEqual(formalSession)

    unavailable = false
    await store.retrySessionConfirmation()
    expect(store.sessionConfirmation.value).toBe('confirmed')
    expect(store.error.value).toBeNull()
  })

  it('clears a cached WeChat session and requests one relogin prompt after a 401', async () => {
    const fixture = dependencies()
    const cached = await fixture.repository.loginWithWechat('test-code')
    if (cached.type !== 'session')
      throw new Error('Expected an active test session')
    const formalSession = { ...cached.session, sessionId: 'expired-formal-session' }
    fixture.memory.storage.write(formalSession)
    const store = createAccountStore({
      ...fixture.options,
      runtimeConfig: { ...fixture.options.runtimeConfig, backendMode: 'remote', mockProviderEnabled: false, apiBaseUrl: 'https://api.example.com' },
      repository: {
        ...fixture.repository,
        getCurrentAccount: async () => {
          throw new HttpRequestError({ kind: 'unauthorized', statusCode: 401, message: 'Expired' })
        },
      },
    })

    await store.initialize()

    expect(store.isAuthenticated.value).toBe(false)
    expect(store.sessionConfirmation.value).toBe('expired')
    expect(store.reloginPromptPending.value).toBe(true)
    expect(fixture.memory.readRaw()).toBeUndefined()
    expect(store.consumeReloginPrompt()).toBe(true)
    expect(store.sessionConfirmation.value).toBe('not-required')
    expect(store.consumeReloginPrompt()).toBe(false)
  })

  it('updates only supported profile fields and uses a closure reauth token', async () => {
    const fixture = dependencies()
    const store = createAccountStore(fixture.options)
    await store.initialize()
    await store.loginWithWechat()
    await store.updateNickname('新的昵称')
    await store.updatePhoneWithWechatCode('phone-code')
    const closure = await store.createClosureRequest()

    expect(store.currentAccount.value).toMatchObject({
      displayName: '新的昵称',
      maskedPhone: '138****8000',
      status: 'closurePending',
    })
    expect(closure?.status).toBe('pending')

    await store.reauthenticateForClosure()
    await store.cancelClosureRequest()
    expect(store.currentAccount.value?.status).toBe('active')
  })

  it('does not send a login code or contact the backend after privacy refusal', async () => {
    const fixture = dependencies()
    const getCode = vi.fn(async () => 'code')
    const login = vi.spyOn(fixture.repository, 'loginWithWechat')
    const store = createAccountStore({
      ...fixture.options,
      wechatLoginCodeProvider: { getCode },
      privacy: {
        canAutoLogin: async () => false,
        authorize: async () => { throw new Error('请先同意隐私保护指引。') },
        openContract: vi.fn(),
      },
    })
    await expect(store.loginWithWechat({ explicit: true })).rejects.toThrow('请先同意')
    expect(getCode).not.toHaveBeenCalled()
    expect(login).not.toHaveBeenCalled()
    expect(store.isAuthenticated.value).toBe(false)
  })

  it('signs in silently without asking for privacy consent', async () => {
    const fixture = dependencies()
    const authorize = vi.fn(async () => {
      throw new Error('请先同意隐私保护指引。')
    })
    const store = createAccountStore({
      ...fixture.options,
      privacy: { canAutoLogin: async () => false, authorize, openContract: vi.fn() },
    })
    expect(await store.canAutoLogin()).toBe(true)
    expect(store.privacyRequired.value).toBe(true)
    await store.loginWithWechat()
    expect(authorize).not.toHaveBeenCalled()
    expect(store.isAuthenticated.value).toBe(true)
  })

  describe('avatar upload', () => {
    type UploadOptions = Parameters<UniUploadTransport>[0]
    type UploadReply = { statusCode: number, data: unknown } | 'network'

    function remoteAccount(avatar: { type: 'preset', presetId: string, url: string } | { type: 'custom', avatarId: string, url: string }) {
      return {
        accountId: 'account-1',
        nickname: 'Contexta_User',
        avatar,
        loginProviders: ['wechat'],
        maskedPhone: null,
        status: 'active',
      }
    }

    const presetAvatar = { type: 'preset', presetId: 'anonymous-avatar-01', url: 'https://api.example.com/avatars/v1/anonymous-avatar-01.webp' } as const
    const customAvatar = { type: 'custom', avatarId: 'avatar-1', url: 'https://api.example.com/api/v1/learner-avatars/avatar-1' } as const

    /** A remote account store whose `uni.uploadFile` answers with the queued replies. */
    async function remoteStore(replies: UploadReply[]) {
      const uploads: UploadOptions[] = []
      let holdUploads = false
      let deliver: (() => void) | null = null
      const transport: UniUploadTransport = (options) => {
        uploads.push(options)
        const reply = replies.shift() ?? { statusCode: 200, data: JSON.stringify({ account: remoteAccount(customAvatar), requestId: 'req-1' }) }
        deliver = () => {
          if (reply === 'network')
            options.fail?.({ errMsg: 'uploadFile:fail timeout' })
          else
            options.success?.({ statusCode: reply.statusCode, data: typeof reply.data === 'string' ? reply.data : JSON.stringify(reply.data), errMsg: 'uploadFile:ok' })
        }
        if (!holdUploads)
          deliver()
      }
      const requestClient: HttpRequestClient = {
        async request<T>() {
          return {
            requestId: 'req-login',
            purpose: 'login',
            sessionId: 'session-1',
            accessToken: 'access-token',
            accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
            account: remoteAccount(presetAvatar),
          } as T
        },
      }
      const fixture = dependencies()
      const store = createAccountStore({
        ...fixture.options,
        runtimeConfig: { ...fixture.options.runtimeConfig, backendMode: 'remote', mockProviderEnabled: false, apiBaseUrl: 'https://api.example.com' },
        repository: createRemoteAccountRepository({
          requestClient,
          uploadClient: createHttpFileUploadClient({ baseUrl: 'https://api.example.com', transport }),
        }),
      })
      await store.initialize()
      await store.loginWithWechat({ explicit: true })
      return {
        store,
        uploads,
        hold: () => holdUploads = true,
        release: () => deliver?.(),
      }
    }

    function errorReply(statusCode: number, code: string): UploadReply {
      return { statusCode, data: { code, message: 'server message', requestId: 'req-error' } }
    }

    it('replaces the current account avatar with the uploaded one', async () => {
      const { store, uploads } = await remoteStore([])
      expect(store.currentAccount.value?.avatarUrl).toBe(presetAvatar.url)

      await store.uploadAvatar('wxfile://tmp/avatar.jpg')

      expect(store.currentAccount.value?.avatarUrl).toBe(customAvatar.url)
      expect(store.error.value).toBeNull()
      expect(uploads[0]).toMatchObject({
        url: 'https://api.example.com/api/v1/me/avatar',
        filePath: 'wxfile://tmp/avatar.jpg',
        name: 'file',
        header: { Authorization: 'Bearer access-token' },
      })
      expect(uploads[0].header['Idempotency-Key']).toEqual(expect.any(String))
    })

    it.each([
      [errorReply(429, 'RATE_LIMITED'), '今天更换头像的次数已用完，请明天再试。'],
      [errorReply(422, 'AVATAR_IMAGE_INVALID'), '这张图片无法使用，请换一张。'],
      [errorReply(503, 'AVATAR_STORAGE_UNAVAILABLE'), '头像服务暂时不可用，请稍后再试。'],
      [errorReply(403, 'AVATAR_UPLOAD_NOT_AVAILABLE'), '头像服务暂时不可用，请稍后再试。'],
      [errorReply(422, 'INVALID_REQUEST'), '头像没有更新，请重试。'],
      ['network' as const, '网络连接失败，头像没有更新，请重试。'],
    ])('keeps the current avatar and explains the failure', async (reply, message) => {
      const { store } = await remoteStore([reply])

      await expect(store.uploadAvatar('wxfile://tmp/avatar.jpg')).rejects.toBeTruthy()

      expect(store.currentAccount.value?.avatarUrl).toBe(presetAvatar.url)
      expect(store.isAuthenticated.value).toBe(true)
      expect(store.error.value?.message).toBe(message)
    })

    it('retries the same image after a network failure with the same idempotency key', async () => {
      const { store, uploads } = await remoteStore(['network'])

      await expect(store.uploadAvatar('wxfile://tmp/avatar.jpg')).rejects.toBeTruthy()
      await store.uploadAvatar('wxfile://tmp/avatar.jpg')
      await store.uploadAvatar('wxfile://tmp/another.jpg')

      const keys = uploads.map(upload => upload.header['Idempotency-Key'])
      expect(keys[1]).toBe(keys[0])
      expect(keys[2]).not.toBe(keys[1])
      expect(store.currentAccount.value?.avatarUrl).toBe(customAvatar.url)
    })

    it('does not start a second upload while one is in flight', async () => {
      const { store, uploads, hold, release } = await remoteStore([])
      hold()

      const first = store.uploadAvatar('wxfile://tmp/avatar.jpg')
      await expect(store.uploadAvatar('wxfile://tmp/avatar.jpg')).rejects.toMatchObject({ kind: 'busy' })
      await vi.waitFor(() => expect(uploads).toHaveLength(1))
      release()
      await first

      expect(uploads).toHaveLength(1)
      expect(store.currentAccount.value?.avatarUrl).toBe(customAvatar.url)
    })

    it('ends the session when the upload is rejected as unauthenticated', async () => {
      const { store } = await remoteStore([errorReply(401, 'SESSION_EXPIRED')])

      await expect(store.uploadAvatar('wxfile://tmp/avatar.jpg')).rejects.toBeTruthy()

      expect(store.isAuthenticated.value).toBe(false)
      expect(store.reloginPromptPending.value).toBe(true)
    })

    it('shows the chosen image locally in fixture mode', async () => {
      const fixture = dependencies()
      const store = createAccountStore(fixture.options)
      await store.initialize()
      await store.loginWithWechat()

      await store.uploadAvatar('wxfile://tmp/avatar.jpg')

      expect(store.currentAccount.value?.avatarUrl).toBe('wxfile://tmp/avatar.jpg')
    })
  })
})
