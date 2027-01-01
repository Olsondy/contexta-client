import { describe, expect, it, vi } from 'vitest'
import { readWechatEnvironmentVersion } from '../src/adapters/wechat-environment'
import { AccountRuntimeConfigError, resolveAccountRuntimeConfig } from '../src/config/account-runtime'

const environment = {
  VITE_MOCK_PROVIDER_ENABLED: 'false',
  VITE_API_BASE_URL: 'https://api-staging.mycontexta.com/',
  VITE_API_BASE_URL_PRODUCTION: 'https://api.mycontexta.com/',
}

describe('wechat API environment', () => {
  it.each([
    ['develop', 'https://api-staging.mycontexta.com'],
    ['trial', 'https://api-staging.mycontexta.com'],
    ['release', 'https://api.mycontexta.com'],
  ] as const)('selects the origin of a staging package running as %s', (version, origin) => {
    const getAccountInfo = vi.fn(() => ({ miniProgram: { envVersion: version } }))
    const config = resolveAccountRuntimeConfig(environment, readWechatEnvironmentVersion(getAccountInfo))
    expect(config.apiBaseUrl).toBe(origin)
    expect(config.backendMode).toBe('remote')
    expect(Object.isFrozen(config)).toBe(true)
    expect(getAccountInfo).toHaveBeenCalledOnce()
  })

  it.each(['develop', 'trial', 'release'] as const)('keeps a production package on production when running as %s', (version) => {
    const production = environment.VITE_API_BASE_URL_PRODUCTION
    expect(resolveAccountRuntimeConfig({ ...environment, VITE_API_BASE_URL: production }, version).apiBaseUrl).toBe('https://api.mycontexta.com')
  })

  it.each([undefined, '', 'unknown'])('refuses to guess when envVersion is %s', (envVersion) => {
    expect(() => readWechatEnvironmentVersion(() => ({ miniProgram: { envVersion } }))).toThrow('Unable to determine')
  })

  it('propagates a host failure instead of selecting another environment', () => {
    expect(() => readWechatEnvironmentVersion(() => {
      throw new Error('Host unavailable')
    })).toThrow('Host unavailable')
  })

  it.each(['develop', 'trial', 'release'] as const)('requires both origins in a %s package', (version) => {
    expect(() => resolveAccountRuntimeConfig({
      ...environment,
      VITE_API_BASE_URL: '',
    }, version)).toThrow(AccountRuntimeConfigError)
    expect(() => resolveAccountRuntimeConfig({
      ...environment,
      VITE_API_BASE_URL_PRODUCTION: '',
    }, version)).toThrow(AccountRuntimeConfigError)
  })

  it('rejects an insecure embedded origin', () => {
    expect(() => resolveAccountRuntimeConfig({
      ...environment,
      VITE_API_BASE_URL_PRODUCTION: 'http://api.mycontexta.com',
    }, 'trial')).toThrow('must use HTTPS')
  })

  it('keeps H5 on its build-time URL even when both WeChat origins are present', () => {
    expect(resolveAccountRuntimeConfig({ ...environment, VITE_API_BASE_URL: 'http://localhost:3100' }).apiBaseUrl).toBe('http://localhost:3100')
  })

  it.each(['develop', 'trial', 'release'] as const)('keeps local development on its configured URL even with host environment %s', (version) => {
    expect(resolveAccountRuntimeConfig({ ...environment, VITE_API_BASE_URL: 'http://localhost:3100', DEV: true }, version).apiBaseUrl).toBe('http://localhost:3100')
    expect(resolveAccountRuntimeConfig({
      DEV: true,
      VITE_MOCK_PROVIDER_ENABLED: 'false',
      VITE_API_BASE_URL: 'https://local-api.example.com',
    }, version).apiBaseUrl).toBe('https://local-api.example.com')
  })

  it('initializes a local WeChat development module without reading the host environment', async () => {
    const getAccountInfoSync = vi.fn(() => {
      throw new Error('Host environment must not be read')
    })
    vi.resetModules()
    vi.stubGlobal('wx', { getAccountInfoSync })
    vi.stubEnv('DEV', true)
    vi.stubEnv('UNI_PLATFORM', 'mp-weixin')
    vi.stubEnv('VITE_MOCK_PROVIDER_ENABLED', 'false')
    vi.stubEnv('VITE_API_BASE_URL', 'http://192.168.1.2:3100')
    try {
      const { accountRuntimeConfig } = await import('../src/config/account-runtime')
      expect(accountRuntimeConfig.apiBaseUrl).toBe('http://192.168.1.2:3100')
      expect(getAccountInfoSync).not.toHaveBeenCalled()
    }
    finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })

  it('keeps explicit local mock configuration independent of remote origins', () => {
    expect(resolveAccountRuntimeConfig({ VITE_MOCK_PROVIDER_ENABLED: 'true' }, 'develop')).toMatchObject({
      backendMode: 'fixture',
      apiBaseUrl: '',
    })
  })
})
