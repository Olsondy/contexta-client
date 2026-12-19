import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWechatPrivacyAdapter, WechatPrivacyError } from '../src/adapters/wechat-privacy'

afterEach(() => vi.unstubAllGlobals())

describe('weChat host privacy authorization', () => {
  it('checks platform consent without presenting a dialog', async () => {
    const authorize = vi.fn()
    vi.stubGlobal('wx', {
      getPrivacySetting: (options: WechatMiniprogram.GetPrivacySettingOption) => options.success?.({ needAuthorization: true, privacyContractName: '隐私保护指引', errMsg: 'ok' }),
      requirePrivacyAuthorize: authorize,
    })
    expect(await createWechatPrivacyAdapter().canAutoLogin()).toBe(false)
    expect(authorize).not.toHaveBeenCalled()
  })

  it('allows silent recovery only when the platform says consent is complete', async () => {
    vi.stubGlobal('wx', {
      getPrivacySetting: (options: WechatMiniprogram.GetPrivacySettingOption) => options.success?.({ needAuthorization: false, privacyContractName: '隐私保护指引', errMsg: 'ok' }),
    })
    expect(await createWechatPrivacyAdapter().canAutoLogin()).toBe(true)
  })

  it('returns a readable refusal without leaking the host error', async () => {
    vi.stubGlobal('wx', {
      requirePrivacyAuthorize: (options: WechatMiniprogram.RequirePrivacyAuthorizeOption) => options.fail?.({ errMsg: 'host-private-error' }),
    })
    await expect(createWechatPrivacyAdapter().authorize()).rejects.toThrow(WechatPrivacyError)
    await expect(createWechatPrivacyAdapter().authorize()).rejects.toThrow('请阅读并同意隐私保护指引后登录')
  })

  it('fails closed on unsupported host versions', async () => {
    vi.stubGlobal('wx', {})
    expect(await createWechatPrivacyAdapter().canAutoLogin()).toBe(false)
    await expect(createWechatPrivacyAdapter().authorize()).rejects.toThrow('请更新微信')
  })
})
