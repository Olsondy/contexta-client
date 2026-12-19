import { describe, expect, it } from 'vitest'
import { createAccountLogoutIntentStorage } from '../src/services/account-logout-intent'

describe('account logout intent', () => {
  it('keeps explicit logout separate for staging, production and legacy storage', () => {
    const values = new Map<string, boolean>()
    const adapter = {
      getStorageSync: (key: string) => values.get(key),
      setStorageSync: (key: string, value: boolean) => { values.set(key, value) },
      removeStorageSync: (key: string) => { values.delete(key) },
    }
    const legacy = createAccountLogoutIntentStorage(adapter)
    const staging = createAccountLogoutIntentStorage(adapter, 'https://api-staging.mycontexta.com')
    const production = createAccountLogoutIntentStorage(adapter, 'https://api.mycontexta.com')
    legacy.markWechatExplicitLogout()
    expect(staging.hasWechatExplicitLogout()).toBe(false)
    expect(production.hasWechatExplicitLogout()).toBe(false)
    staging.markWechatExplicitLogout()
    expect(staging.hasWechatExplicitLogout()).toBe(true)
    expect(production.hasWechatExplicitLogout()).toBe(false)
    production.markWechatExplicitLogout()
    staging.clearWechatExplicitLogout()
    expect(staging.hasWechatExplicitLogout()).toBe(false)
    expect(production.hasWechatExplicitLogout()).toBe(true)
    expect(legacy.hasWechatExplicitLogout()).toBe(true)
  })
})
