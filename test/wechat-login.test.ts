import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_FIXTURE_WECHAT_CODE,
  createFixtureWechatLoginCodeProvider,
  createUniWechatLoginCodeProvider,
  WechatLoginCodeError,
} from '../src/adapters/wechat-login'

describe('wechat login code adapter', () => {
  it('obtains a one-time code through uni.login-compatible options', async () => {
    const provider = createUniWechatLoginCodeProvider((options) => {
      expect(options).toMatchObject({
        provider: 'weixin',
        onlyAuthorize: true,
        timeout: 10_000,
      })
      options.success({ code: 'one-time-code' })
    })

    await expect(provider.getCode()).resolves.toBe('one-time-code')
  })

  it('rejects missing codes and exposes an explicit local fixture provider', async () => {
    const provider = createUniWechatLoginCodeProvider((options) => {
      options.success({ errMsg: 'login:ok' })
    })
    const fixtureProvider = createFixtureWechatLoginCodeProvider()

    await expect(provider.getCode()).rejects.toBeInstanceOf(WechatLoginCodeError)
    await expect(fixtureProvider.getCode()).resolves.toBe(ACCOUNT_FIXTURE_WECHAT_CODE)
  })
})
