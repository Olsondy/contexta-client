import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_NICKNAME_FALLBACK_STORAGE_KEY,
  createAccountNicknameFallbackService,
} from '../src/services/account-nickname-fallback'

function createMemoryAdapter() {
  let value: unknown
  let writtenKey = ''
  return {
    adapter: {
      getStorageSync: () => value,
      setStorageSync: (key: string, nextValue: string) => {
        writtenKey = key
        value = nextValue
      },
    },
    readRaw: () => value,
    readWrittenKey: () => writtenKey,
  }
}

describe('account nickname fallback', () => {
  it('assigns and restores a stable Contexta nickname per account', () => {
    const memory = createMemoryAdapter()
    const service = createAccountNicknameFallbackService(memory.adapter, () => 0)

    const first = service.getOrCreate('account-1')
    const restored = createAccountNicknameFallbackService(memory.adapter, () => 0.99)
      .getOrCreate('account-1')

    expect(first).toBe('Contexta_AAAA')
    expect(restored).toBe(first)
    expect(memory.readWrittenKey()).toBe(ACCOUNT_NICKNAME_FALLBACK_STORAGE_KEY)
    expect(memory.readRaw()).toContain('"account-1":"Contexta_AAAA"')
  })
})
