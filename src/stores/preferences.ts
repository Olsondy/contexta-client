import type { WordIdentity } from '@/domain/word-group'
import { computed, readonly, ref } from 'vue'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'
export type PronunciationPreference = 'us' | 'uk'

export interface PreferenceState {
  theme: ThemePreference
  pronunciation: PronunciationPreference
  /** Last word seen on the learning home, per wordbook (Client ADR 0042); device-only. */
  lastWords: Record<string, WordIdentity>
  /** Whether an opened word card has already leaned once to teach the sideways swipe. */
  wordSwipeHintShown: boolean
}

export interface PreferenceStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
}

export interface PreferenceStoreDependencies {
  storage: PreferenceStorageAdapter
  getSystemTheme: () => ResolvedTheme
  subscribeSystemTheme?: (listener: (theme: ResolvedTheme) => void) => () => void
}

export const PREFERENCE_STORAGE_KEY = 'ctxa.preferences.v1'

export const DEFAULT_PREFERENCES: Readonly<PreferenceState> = Object.freeze({
  theme: 'system',
  pronunciation: 'us',
  lastWords: {},
  wordSwipeHintShown: false,
})

function optionalId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : undefined
}

function parseLastWords(value: unknown): Record<string, WordIdentity> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return {}
  const result: Record<string, WordIdentity> = {}
  for (const [wordbookId, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!optionalId(wordbookId) || typeof entry !== 'object' || entry === null)
      continue
    const record = entry as Record<string, unknown>
    const word = optionalId(record.word)
    const releaseItemId = optionalId(record.releaseItemId)
    const wordId = optionalId(record.wordId)
    if (word && (releaseItemId || wordId))
      result[wordbookId] = { word, ...(releaseItemId ? { releaseItemId } : {}), ...(wordId ? { wordId } : {}) }
  }
  return result
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

function isPronunciationPreference(value: unknown): value is PronunciationPreference {
  return value === 'us' || value === 'uk'
}

export function parsePreferences(value: unknown): PreferenceState {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { ...DEFAULT_PREFERENCES }

  const record = value as Record<string, unknown>
  return {
    theme: isThemePreference(record.theme) ? record.theme : DEFAULT_PREFERENCES.theme,
    pronunciation: isPronunciationPreference(record.pronunciation)
      ? record.pronunciation
      : DEFAULT_PREFERENCES.pronunciation,
    lastWords: parseLastWords(record.lastWords),
    wordSwipeHintShown: record.wordSwipeHintShown === true,
  }
}

export function createPreferenceStore(dependencies: PreferenceStoreDependencies) {
  const mutableState = ref<PreferenceState>({ ...DEFAULT_PREFERENCES })
  const systemTheme = ref<ResolvedTheme>(dependencies.getSystemTheme())
  let initialized = false
  let unsubscribeSystemTheme: (() => void) | undefined

  const state = readonly(mutableState)
  const theme = computed(() => mutableState.value.theme)
  const pronunciation = computed(() => mutableState.value.pronunciation)
  const resolvedTheme = computed<ResolvedTheme>(() => (
    mutableState.value.theme === 'system'
      ? systemTheme.value
      : mutableState.value.theme
  ))

  function persist() {
    try {
      dependencies.storage.setStorageSync(PREFERENCE_STORAGE_KEY, { ...mutableState.value })
    }
    catch {
      // A full or unavailable storage only loses a device convenience.
    }
  }

  function initialize() {
    if (initialized)
      return

    initialized = true
    try {
      mutableState.value = parsePreferences(
        dependencies.storage.getStorageSync(PREFERENCE_STORAGE_KEY),
      )
    }
    catch {
      mutableState.value = { ...DEFAULT_PREFERENCES }
    }

    systemTheme.value = dependencies.getSystemTheme()
    unsubscribeSystemTheme = dependencies.subscribeSystemTheme?.((nextTheme) => {
      systemTheme.value = nextTheme
    })
  }

  function setTheme(nextTheme: ThemePreference) {
    mutableState.value = { ...mutableState.value, theme: nextTheme }
    persist()
  }

  function setPronunciation(nextPronunciation: PronunciationPreference) {
    mutableState.value = {
      ...mutableState.value,
      pronunciation: nextPronunciation,
    }
    persist()
  }

  function rememberWord(wordbookId: string, word: WordIdentity) {
    const previous = mutableState.value.lastWords[wordbookId]
    if (previous?.word === word.word && previous.releaseItemId === word.releaseItemId && previous.wordId === word.wordId)
      return
    mutableState.value = {
      ...mutableState.value,
      lastWords: { ...mutableState.value.lastWords, [wordbookId]: word },
    }
    persist()
  }

  function markWordSwipeHintShown() {
    if (mutableState.value.wordSwipeHintShown)
      return
    mutableState.value = { ...mutableState.value, wordSwipeHintShown: true }
    persist()
  }

  function dispose() {
    unsubscribeSystemTheme?.()
    unsubscribeSystemTheme = undefined
    initialized = false
  }

  return {
    state,
    theme,
    pronunciation,
    resolvedTheme,
    initialize,
    setTheme,
    setPronunciation,
    rememberWord,
    markWordSwipeHintShown,
    dispose,
  }
}

function getRuntimeSystemTheme(): ResolvedTheme {
  let resolvedTheme: ResolvedTheme = 'dark'

  // #ifdef H5
  if (typeof window !== 'undefined') {
    resolvedTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
  }
  // #endif

  // #ifdef MP-WEIXIN
  const theme = wx.getAppBaseInfo().theme
  resolvedTheme = theme === 'dark' ? 'dark' : 'light'
  // #endif

  return resolvedTheme
}

function subscribeRuntimeSystemTheme(listener: (theme: ResolvedTheme) => void) {
  const cleanups: Array<() => void> = []

  // #ifdef H5
  if (typeof window !== 'undefined') {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => listener(event.matches ? 'dark' : 'light')
    media.addEventListener('change', handleChange)
    cleanups.push(() => media.removeEventListener('change', handleChange))
  }
  // #endif

  // #ifdef MP-WEIXIN
  const handleChange = (result: WechatMiniprogram.OnThemeChangeListenerResult) => {
    listener(result.theme === 'dark' ? 'dark' : 'light')
  }
  wx.onThemeChange(handleChange)
  cleanups.push(() => wx.offThemeChange(handleChange))
  // #endif

  return () => cleanups.forEach(cleanup => cleanup())
}

function createRuntimeDependencies(): PreferenceStoreDependencies {
  return {
    storage: {
      getStorageSync: key => uni.getStorageSync(key),
      setStorageSync: (key, value) => uni.setStorageSync(key, value),
    },
    getSystemTheme: getRuntimeSystemTheme,
    subscribeSystemTheme: subscribeRuntimeSystemTheme,
  }
}

let preferenceStoreSingleton: ReturnType<typeof createPreferenceStore> | undefined

export function usePreferenceStore() {
  if (!preferenceStoreSingleton) {
    preferenceStoreSingleton = createPreferenceStore(createRuntimeDependencies())
    preferenceStoreSingleton.initialize()
  }
  return preferenceStoreSingleton
}

export function resetPreferenceStoreForTests() {
  preferenceStoreSingleton?.dispose()
  preferenceStoreSingleton = undefined
}
