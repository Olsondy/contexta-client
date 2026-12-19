import { describe, expect, it } from 'vitest'
import {
  APP_CACHE_KEY_PREFIX,
  createAppCacheService,
  formatCacheSize,
} from '../src/services/app-cache'

describe('app cache service', () => {
  it('reports an empty cache without touching unrelated storage', () => {
    const service = createAppCacheService({
      getStorageInfoSync: () => ({ keys: ['ctxa.account.session.v1'] }),
      getStorageSync: () => ({ accessToken: 'keep-me' }),
      removeStorageSync: () => {
        throw new Error('unrelated storage must not be removed')
      },
    })

    expect(service.getSummary()).toEqual({ bytes: 0, entryCount: 0 })
    expect(service.clear()).toMatchObject({
      entryCount: 0,
      failedEntryCount: 0,
      remainingBytes: 0,
      remainingEntryCount: 0,
    })
  })

  it('counts and clears only disposable cache entries', () => {
    const values = new Map<string, unknown>([
      [`${APP_CACHE_KEY_PREFIX}wordbook-cover`, 'cached'],
      ['ctxa.account.session.v1', { accessToken: 'keep-me' }],
      ['ctxa.preferences.v1', { theme: 'dark' }],
    ])
    const removed: string[] = []
    const service = createAppCacheService({
      getStorageInfoSync: () => ({ keys: [...values.keys()] }),
      getStorageSync: key => values.get(key),
      removeStorageSync: (key) => {
        removed.push(key)
        values.delete(key)
      },
    })

    expect(service.getSummary()).toMatchObject({ entryCount: 1 })
    expect(service.clear()).toMatchObject({ entryCount: 1 })
    expect(removed).toEqual([`${APP_CACHE_KEY_PREFIX}wordbook-cover`])
    expect(values.has('ctxa.account.session.v1')).toBe(true)
    expect(values.has('ctxa.preferences.v1')).toBe(true)
  })

  it('formats small cache sizes without overstating precision', () => {
    expect(formatCacheSize(0)).toBe('0 B')
    expect(formatCacheSize(1536)).toBe('1.5 KB')
    expect(formatCacheSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })

  it('continues safely when one disposable cache entry cannot be removed', () => {
    const retainedKey = `${APP_CACHE_KEY_PREFIX}locked`
    const removableKey = `${APP_CACHE_KEY_PREFIX}temporary`
    const values = new Map<string, unknown>([
      [retainedKey, 'keep-until-retry'],
      [removableKey, 'remove-now'],
      ['ctxa.account.session.v1', { accessToken: 'keep-me' }],
    ])
    const service = createAppCacheService({
      getStorageInfoSync: () => ({ keys: [...values.keys()] }),
      getStorageSync: key => values.get(key),
      removeStorageSync: (key) => {
        if (key === retainedKey)
          throw new Error('locked')
        values.delete(key)
      },
    })

    expect(service.clear()).toMatchObject({
      entryCount: 2,
      failedEntryCount: 1,
      remainingEntryCount: 1,
    })
    expect(values.has(removableKey)).toBe(false)
    expect(values.has(retainedKey)).toBe(true)
    expect(values.has('ctxa.account.session.v1')).toBe(true)
  })

  it('reports disposable entries that remain after a silent removal failure', () => {
    const retainedKey = `${APP_CACHE_KEY_PREFIX}retained`
    const values = new Map<string, unknown>([[retainedKey, 'still-here']])
    const service = createAppCacheService({
      getStorageInfoSync: () => ({ keys: [...values.keys()] }),
      getStorageSync: key => values.get(key),
      removeStorageSync: () => {},
    })

    expect(service.clear()).toMatchObject({
      failedEntryCount: 0,
      remainingEntryCount: 1,
    })
  })
})
