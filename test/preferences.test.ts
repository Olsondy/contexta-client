import { describe, expect, it } from 'vitest'
import {
  createPreferenceStore,
  DEFAULT_PREFERENCES,
  PREFERENCE_STORAGE_KEY,
} from '../src/stores/preferences'

describe('preference store', () => {
  it('persists theme and pronunciation while resolving system theme changes', () => {
    const stored = new Map<string, unknown>()
    let notifyTheme: ((theme: 'light' | 'dark') => void) | undefined
    const store = createPreferenceStore({
      storage: {
        getStorageSync: key => stored.get(key),
        setStorageSync: (key, value) => stored.set(key, value),
      },
      getSystemTheme: () => 'light',
      subscribeSystemTheme: (listener) => {
        notifyTheme = listener
        return () => undefined
      },
    })

    store.initialize()
    expect(store.state.value).toEqual(DEFAULT_PREFERENCES)
    expect(store.resolvedTheme.value).toBe('light')

    notifyTheme?.('dark')
    expect(store.resolvedTheme.value).toBe('dark')

    store.setTheme('light')
    store.setPronunciation('uk')
    expect(store.resolvedTheme.value).toBe('light')
    expect(stored.get(PREFERENCE_STORAGE_KEY)).toEqual({
      theme: 'light',
      pronunciation: 'uk',
      lastWords: {},
      wordSwipeHintShown: false,
    })
  })

  it('remembers the last word per wordbook and the one-time swipe hint', () => {
    const stored = new Map<string, unknown>()
    const store = createPreferenceStore({
      storage: {
        getStorageSync: key => stored.get(key),
        setStorageSync: (key, value) => stored.set(key, value),
      },
      getSystemTheme: () => 'light',
    })
    store.initialize()
    store.rememberWord('book-a', { word: 'prized', releaseItemId: 'item-1' })
    store.rememberWord('book-b', { word: 'bolster', wordId: 'word-9' })
    store.markWordSwipeHintShown()

    const reopened = createPreferenceStore({
      storage: { getStorageSync: key => stored.get(key), setStorageSync: () => undefined },
      getSystemTheme: () => 'light',
    })
    reopened.initialize()
    expect(reopened.state.value.lastWords).toEqual({
      'book-a': { word: 'prized', releaseItemId: 'item-1' },
      'book-b': { word: 'bolster', wordId: 'word-9' },
    })
    expect(reopened.state.value.wordSwipeHintShown).toBe(true)
  })

  it('drops malformed remembered words and survives a failing storage write', () => {
    const store = createPreferenceStore({
      storage: {
        getStorageSync: () => ({ lastWords: { 'book': { word: 'x' }, 'other': 'nope', '': { word: 'y', wordId: 'w' } }, wordSwipeHintShown: 'yes' }),
        setStorageSync: () => { throw new Error('full') },
      },
      getSystemTheme: () => 'light',
    })
    store.initialize()
    expect(store.state.value.lastWords).toEqual({})
    expect(store.state.value.wordSwipeHintShown).toBe(false)
    expect(() => store.rememberWord('book', { word: 'x', wordId: 'w' })).not.toThrow()
    expect(store.state.value.lastWords.book).toEqual({ word: 'x', wordId: 'w' })
  })

  it('falls back safely when stored preferences are malformed', () => {
    const store = createPreferenceStore({
      storage: {
        getStorageSync: () => ({ theme: 'sepia', pronunciation: 'robot' }),
        setStorageSync: () => undefined,
      },
      getSystemTheme: () => 'dark',
    })

    store.initialize()
    expect(store.state.value).toEqual(DEFAULT_PREFERENCES)
  })

  it('ignores the obsolete persisted brand intro marker', () => {
    const store = createPreferenceStore({
      storage: {
        getStorageSync: () => ({ theme: 'dark', pronunciation: 'us', brandIntroSeen: true }),
        setStorageSync: () => undefined,
      },
      getSystemTheme: () => 'dark',
    })

    store.initialize()
    expect(store.state.value).toEqual({
      theme: 'dark',
      pronunciation: 'us',
      lastWords: {},
      wordSwipeHintShown: false,
    })
  })
})
