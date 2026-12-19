import type { BuddySnapshot } from '@/data/buddy/facade'
import type { LearningSummarySnapshot } from '@/services/learning-summary-storage'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { useImageResource } from '@/composables/useImageResource'
import { describePracticeSummary } from '@/domain/practice-summary'

const script = readFileSync('src/pages/profile/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
  .replace(/\/\/ #ifdef H5[\s\S]*?\/\/ #endif/g, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const sampleGrowth = {
  daily: { date: '2026-11-06' },
  practiceDays: { currentStreak: 2, longestStreak: 2, totalDays: 3, lastCompletedDate: '2026-11-06' },
  pointsBalance: 20,
}

function setup() {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const snapshot = ref({
    ready: false,
    progressReady: false,
    wordbooks: [{ id: 'book', title: 'Book', vocabularyTotal: 10 }],
    activeWordbookId: 'book',
    progress: { completedWordCount: 1, vocabularyTotal: 10, wordbookId: 'book' },
    growth: null as typeof sampleGrowth | null,
  })
  const account = {
    currentAccount: ref({ id: 'first', displayName: 'First' }),
    isAuthenticated: ref(true),
    privacyRequired: ref(false),
    status: ref('authenticated'),
    sessionConfirmation: ref('confirmed'),
    reloginPromptPending: ref(false),
  }
  const learning = {
    loadProgress: vi.fn(async () => {
      snapshot.value = { ...snapshot.value, progressReady: true }
      return snapshot.value
    }),
    loadGrowth: vi.fn(async () => {
      snapshot.value = { ...snapshot.value, growth: sampleGrowth }
      return snapshot.value
    }),
  }
  let buddy: BuddySnapshot = { ready: false, catalog: [], state: null, formsByBuddy: {} }
  let buddyListener: (value: BuddySnapshot) => void = () => {}
  const setBuddy = (value: BuddySnapshot) => {
    buddy = value
    buddyListener(value)
  }
  const buddies = {
    getSnapshot: () => buddy,
    subscribe: (listener: typeof buddyListener) => {
      buddyListener = listener
      return () => {}
    },
    loadCurrentBundle: vi.fn(async () => {
      setBuddy({ ...buddy, ready: true })
      return null
    }),
  }
  const stored: Record<string, LearningSummarySnapshot> = {}
  const storage = {
    read: (id: string) => stored[id] ?? {},
    writeProgress: vi.fn((id: string, progress: LearningSummarySnapshot['progress']) => { stored[id] = { progress } }),
  }
  const bootstrap = vi.fn(async () => {})
  const api = scope.run(() => runInNewContext(`${compiled}\n({ syncProfile, retryProfileResource, loadBuddyEntry, progressAvailable, loadingLearning, growthLoading, learningError, practiceSummary, buddyEntryDetail, buddyArtLoading, buddyRequestFailed, cachedLearningSummary, growth, buddyLoading })`, {
    ref,
    computed,
    getCurrentInstance: () => null,
    watch,
    definePage: () => {},
    onLoad: () => {},
    onShow: () => {},
    onHide: () => {},
    onPageScroll: () => {},
    onUnmounted: (stop: () => void) => cleanup.push(stop),
    useAccountStore: () => account,
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    usePreferenceStore: () => ({ theme: ref('system'), resolvedTheme: ref('light') }),
    usePageCanvas: () => ref('background-color: #f1f2f0;'),
    useAppCacheService: () => ({}),
    createLearningSummaryStorage: () => storage,
    useBuddyData: () => buddies,
    useWechatLogin: () => ({}),
    usePageBlurTransition: () => ({ motionClasses: ref([]) }),
    useAppHeaderScroll: () => ({}),
    useImageResource,
    bootstrapApplication: bootstrap,
    getAccountAvatarFallbackUrl: () => 'brand.svg',
    describeBadgeGallery: () => null,
    isLevelShown: () => false,
    describePracticeSummary,
  }))!
  return { api, learning, snapshot, account, buddies, setBuddy, storage, bootstrap }
}

async function settle() {
  for (let i = 0; i < 12; i++)
    await nextTick()
}

describe('profile independent loading', () => {
  it('shows progress without waiting for growth or buddy art, and ends failed growth placeholders', async () => {
    const { api, learning, buddies } = setup()
    const growth = deferred<never>()
    const buddy = deferred<null>()
    learning.loadGrowth.mockReturnValueOnce(growth.promise)
    buddies.loadCurrentBundle.mockReturnValueOnce(buddy.promise)
    const loading = api.syncProfile()
    await settle()
    expect(api.progressAvailable.value).toBe(true)
    expect(api.loadingLearning.value).toBe(false)
    expect(api.growthLoading.value).toBe(true)
    expect(api.buddyEntryDetail.value).not.toContain('选择一位伙伴')
    growth.reject(new Error('Slow network'))
    await loading
    expect(api.growthLoading.value).toBe(false)
    expect(api.practiceSummary.value).toBeNull()
    expect(api.buddyArtLoading.value).toBe(true)
    buddy.reject(new Error('Unavailable'))
    await settle()
    expect(api.buddyArtLoading.value).toBe(false)
    expect(api.buddyEntryDetail.value).toContain('伙伴暂不可用')
  })

  it('only offers a buddy choice after a successful empty result', async () => {
    const { api } = setup()
    expect(api.buddyEntryDetail.value).not.toContain('选择一位伙伴')
    await api.loadBuddyEntry('first')
    expect(api.buddyEntryDetail.value).toContain('选择一位伙伴')
    expect(api.buddyArtLoading.value).toBe(false)
  })

  it('retains confirmed progress and growth during refresh and its failure', async () => {
    const { api, learning } = setup()
    await api.syncProfile()
    const line = api.practiceSummary.value.line
    const growth = deferred<never>()
    learning.loadGrowth.mockReturnValueOnce(growth.promise)
    learning.loadProgress.mockRejectedValueOnce(new Error('Unavailable'))
    const refreshing = api.syncProfile()
    await settle()
    expect(api.progressAvailable.value).toBe(true)
    expect(api.practiceSummary.value.line).toBe(line)
    growth.reject(new Error('Unavailable'))
    await refreshing
    expect(api.practiceSummary.value.line).toBe(line)
  })

  it('allows a new account read while the old one is pending and ignores old completion', async () => {
    const { api, learning, snapshot, account, storage } = setup()
    const oldProgress = deferred<typeof snapshot.value>()
    const oldGrowth = deferred<typeof snapshot.value>()
    learning.loadProgress.mockReturnValueOnce(oldProgress.promise)
    learning.loadGrowth.mockReturnValueOnce(oldGrowth.promise)
    const oldRead = api.syncProfile()
    await settle()
    account.currentAccount.value = { id: 'second', displayName: 'Second' }
    snapshot.value = { ...snapshot.value, progressReady: false, growth: null }
    await api.syncProfile()
    expect(learning.loadProgress).toHaveBeenCalledTimes(2)
    const newCache = api.cachedLearningSummary.value
    oldProgress.resolve(snapshot.value)
    oldGrowth.reject(new Error('Old request'))
    await oldRead
    expect(storage.writeProgress).toHaveBeenCalledExactlyOnceWith('second', expect.anything())
    expect(api.cachedLearningSummary.value).toBe(newCache)
    expect(api.learningError.value).toBe('')
    expect(api.growth.value).not.toBeNull()
  })

  it('ignores old buddy failures after an account change', async () => {
    const { api, buddies, account, setBuddy } = setup()
    const old = deferred<null>()
    buddies.loadCurrentBundle.mockReturnValueOnce(old.promise)
    const oldRead = api.loadBuddyEntry('first')
    setBuddy({ ready: false, catalog: [], state: null, formsByBuddy: {} })
    account.currentAccount.value = { id: 'second', displayName: 'Second' }
    await api.loadBuddyEntry('second')
    old.reject(new Error('Old request'))
    await oldRead
    expect(api.buddyRequestFailed.value).toBe(false)
    expect(api.buddyLoading.value).toBe(false)
    expect(api.buddyEntryDetail.value).toContain('选择一位伙伴')
  })

  it('retries failed progress while growth is still pending', async () => {
    const { api, learning, snapshot } = setup()
    const growth = deferred<typeof snapshot.value>()
    learning.loadGrowth.mockReturnValueOnce(growth.promise)
    learning.loadProgress.mockRejectedValueOnce(new Error('Progress failed'))
    const original = api.syncProfile()
    await settle()
    expect(api.learningError.value).not.toBe('')
    await api.retryProfileResource('progress')
    expect(learning.loadProgress).toHaveBeenCalledTimes(2)
    expect(learning.loadGrowth).toHaveBeenCalledTimes(1)
    expect(api.progressAvailable.value).toBe(true)
    expect(api.growthLoading.value).toBe(true)
    growth.resolve(snapshot.value)
    await original
  })

  it('retries failed growth while progress is still pending', async () => {
    const { api, learning, snapshot } = setup()
    const progress = deferred<typeof snapshot.value>()
    learning.loadProgress.mockReturnValueOnce(progress.promise)
    learning.loadGrowth.mockRejectedValueOnce(new Error('Growth failed'))
    const original = api.syncProfile()
    await settle()
    expect(api.growthLoading.value).toBe(false)
    await api.retryProfileResource('growth')
    expect(learning.loadGrowth).toHaveBeenCalledTimes(2)
    expect(learning.loadProgress).toHaveBeenCalledTimes(1)
    expect(api.practiceSummary.value).not.toBeNull()
    expect(api.loadingLearning.value).toBe(true)
    progress.resolve(snapshot.value)
    await original
  })

  it('ends all initial placeholders when session preparation fails', async () => {
    const { api, bootstrap, buddies } = setup()
    bootstrap.mockRejectedValueOnce(new Error('Session unavailable'))
    await api.syncProfile()
    expect(buddies.loadCurrentBundle).not.toHaveBeenCalled()
    expect(api.loadingLearning.value).toBe(false)
    expect(api.growthLoading.value).toBe(false)
    expect(api.buddyArtLoading.value).toBe(false)
    expect(api.buddyEntryDetail.value).toContain('伙伴暂不可用')
  })
})
