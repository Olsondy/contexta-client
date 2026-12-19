import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_FIXTURE_NOTICE, AccountRuntimeConfigError, resolveAccountRuntimeConfig } from '../src/config/account-runtime'
import { initialAccountState, parseAccountSession, reduceAccountState } from '../src/domain/account'

describe('account runtime configuration', () => {
  it('uses the explicit local fixture by default', () => {
    expect(resolveAccountRuntimeConfig({})).toEqual({
      mockProviderEnabled: true,
      backendMode: 'fixture',
      apiBaseUrl: '',
      apiTimeoutMs: 10_000,
      fixtureNotice: ACCOUNT_FIXTURE_NOTICE,
    })
  })

  it('requires an absolute API origin for remote mode', () => {
    expect(() => resolveAccountRuntimeConfig({ VITE_MOCK_PROVIDER_ENABLED: 'false' })).toThrow(AccountRuntimeConfigError)
    expect(resolveAccountRuntimeConfig({
      VITE_MOCK_PROVIDER_ENABLED: 'false',
      VITE_API_BASE_URL: 'https://api.example.com/',
    })).toMatchObject({ backendMode: 'remote', apiBaseUrl: 'https://api.example.com' })
  })

  it('accepts remote configuration when the mini-program has no global URL constructor', () => {
    vi.stubGlobal('URL', undefined)
    try {
      expect(resolveAccountRuntimeConfig({
        VITE_MOCK_PROVIDER_ENABLED: 'false',
        VITE_API_BASE_URL: 'http://192.168.1.2:3100/',
      })).toMatchObject({ backendMode: 'remote', apiBaseUrl: 'http://192.168.1.2:3100' })
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    'https://api.example.com',
    'http://localhost:3100',
    'http://192.168.1.2:3100',
    'http://[::1]:3100',
    'HTTPS://api.example.com',
  ])('accepts an absolute HTTP(S) API address: %s', (apiBaseUrl) => {
    expect(resolveAccountRuntimeConfig({
      VITE_MOCK_PROVIDER_ENABLED: 'false',
      VITE_API_BASE_URL: apiBaseUrl,
    }).apiBaseUrl).toBe(apiBaseUrl)
  })

  it.each([
    'api.example.com',
    '/api',
    '//api.example.com',
    'https://',
    'https://:3100',
    'https://api.example.com:abc',
    'https://api.example.com:65536',
    'https://api example.com',
    'ftp://api.example.com',
  ])('rejects a malformed or unsupported API address: %s', (apiBaseUrl) => {
    expect(() => resolveAccountRuntimeConfig({
      VITE_MOCK_PROVIDER_ENABLED: 'false',
      VITE_API_BASE_URL: apiBaseUrl,
    })).toThrow(AccountRuntimeConfigError)
  })
})

describe('account domain', () => {
  it('restores the formal provider session shape', () => {
    const session = parseAccountSession({
      accessToken: 'access-token',
      expiresAt: Date.now() + 3_600_000,
      sessionId: 'session-1',
      provider: 'wechat',
      account: {
        id: 'account-1',
        displayName: 'Contexta_User',
        avatarUrl: 'https://cdn.example/avatar.webp',
        avatarPresetId: 'preset-1',
        maskedPhone: null,
        provider: 'wechat',
        status: 'active',
      },
    })
    expect(session).toMatchObject({ sessionId: 'session-1', provider: 'wechat', account: { status: 'active' } })
  })

  it('keeps unauthenticated status distinct from a formal account', () => {
    const unauthenticated = reduceAccountState(initialAccountState, { type: 'RESTORE_EMPTY' })
    expect(unauthenticated).toMatchObject({ status: 'unauthenticated', session: null })
  })
})
