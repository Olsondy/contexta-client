import { describe, expect, it, vi } from 'vitest'
import {
  CLIENT_INSTANCE_STORAGE_KEY,
  createClientContextProvider,
  resolveClientEnvironment,
} from '../src/services/client-context'

describe('client context', () => {
  it('persists one anonymous installation ID and reuses it across providers', () => {
    const storage = new Map<string, string>()
    const adapter = {
      getStorageSync: (key: string) => storage.get(key),
      setStorageSync: (key: string, value: string) => storage.set(key, value),
    }
    const createInstanceId = vi.fn(() => 'client-instance-0001')
    const first = createClientContextProvider({
      storage: adapter,
      getSystemInfo: () => ({ platform: 'devtools', system: 'macOS 15.0' }),
      createInstanceId,
      appVersion: '1.0.0',
    })
    const second = createClientContextProvider({
      storage: adapter,
      getSystemInfo: () => ({ platform: 'devtools', system: 'macOS 15.0' }),
      createInstanceId,
      appVersion: '1.0.0',
    })

    expect(first.get()).toEqual({
      instanceId: 'client-instance-0001',
      runtime: 'devtools',
      platform: 'macos',
      appVersion: '1.0.0',
    })
    expect(second.get().instanceId).toBe('client-instance-0001')
    expect(storage.get(CLIENT_INSTANCE_STORAGE_KEY)).toBe('client-instance-0001')
    expect(createInstanceId).toHaveBeenCalledTimes(1)
  })

  it('distinguishes real iOS and Android devices from developer tools', () => {
    expect(resolveClientEnvironment({ platform: 'ios', system: 'iOS 19.0' })).toEqual({
      runtime: 'device',
      platform: 'ios',
    })
    expect(resolveClientEnvironment({ platform: 'android', system: 'Android 16' })).toEqual({
      runtime: 'device',
      platform: 'android',
    })
    expect(resolveClientEnvironment({ platform: 'devtools', system: 'Windows 11' })).toEqual({
      runtime: 'devtools',
      platform: 'windows',
    })
  })
})
