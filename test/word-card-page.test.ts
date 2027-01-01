import type { WordCardProgress } from '../src/domain/word-card'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { progressDrawerCount, progressDrawerOpen, progressDrawerRequested } from '../src/composables/progressDrawer'
import { useWordEntryProgress } from '../src/composables/useWordEntryProgress'
import { wordCardEntry, wordCardEntryPending, wordCardEntryUrl } from '../src/composables/wordCardEntry'
import { getTrackLearningPriority } from '../src/domain/learning-content'
import { groupResumeEntries } from '../src/domain/resume'
import { getWordCardActionLabel } from '../src/domain/word-card'
import * as wordGroup from '../src/domain/word-group'
import * as wordbookAccess from '../src/domain/wordbook-access'
import { createPreferenceStore } from '../src/stores/preferences'

const script = readFileSync('src/pages/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import .*$/gm, '')
  .replace(/\/\/ #ifdef H5[\s\S]*?\/\/ #endif/g, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(fn => fn()))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

const practice: WordCardProgress = {
  completed: false,
  hasInProgressSession: true,
  nextPurpose: 'practice',
  questionTotal: 10,
  answeredQuestionCount: 1,
  needsReviewCount: 0,
}
const review: WordCardProgress = { ...practice, completed: true, nextPurpose: 'review', questionTotal: 2, needsReviewCount: 2 }

function memoryPreferences(stored = new Map<string, unknown>()) {
  const store = createPreferenceStore({
    storage: { getStorageSync: key => stored.get(key), setStorageSync: (key, value) => stored.set(key, value) },
    getSystemTheme: () => 'light',
  })
  store.initialize()
  return store
}

function setup(options: { empty?: boolean, phase?: 'prepared' | 'enter' | 'idle', words?: string[], pending?: boolean, locked?: string[], preferences?: ReturnType<typeof memoryPreferences> } = {}) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const snapshot = ref({
    activeWordbookId: 'book',
    wordbooks: [options.locked ? { id: 'book', accessTier: 'paid', learnable: 'trial', trialWordCount: options.words?.length ?? 0 } : { id: 'book' }],
    wordTracks: (options.empty ? [] : options.words ?? ['first', 'second']).map(word => ({ word, wordbookId: 'book', releaseId: 'release', releaseItemId: word, availability: 'available', ...(options.pending ? { detail: 'pending' } : {}) })),
    lockedWords: (options.locked ?? []).map((word, index) => ({ word, wordbookId: 'book', releaseItemId: word, wordId: word, position: 100 + index, senses: [], meaning: '' })),
    progress: { completedWordCount: 0, vocabularyTotal: 2 },
    bookmarks: [],
    ready: !options.empty,
    progressReady: !options.empty,
  })
  const account = { currentAccount: ref({ id: 'owner' }), isAuthenticated: ref(true), privacyRequired: ref(false) }
  const progress = vi.fn().mockResolvedValue(practice)
  const learning = { getWordCardProgress: progress, loadLearning: vi.fn(async () => snapshot.value), listResumeEntries: vi.fn(async () => []), loadWordDetails: vi.fn(async (_keys: { word: string }[]) => {}) }
  const show: (() => void)[] = []
  const hide: (() => void)[] = []
  const navigate = vi.fn()
  const openWordbookUnlock = vi.fn()
  const motionPhase = ref(options.phase ?? 'idle')
  const preferences = options.preferences ?? memoryPreferences()
  const api = scope.run(() => runInNewContext(`${compiled}\n({ currentIndex, currentWord, currentWordProgress, entryLoading, entryDisplayLabel, examButtonLabel, startExam, syncActiveWordbook, learningViewState, learningHandoff, learningPlaceholderDrawn, overviewReady, overviewHandoff, fanRendered, fanWaiting, displayedCompletedWordCount, fanCards, groupKey, changeGroup, shuffleGroup, stepDetail, openWord })`, {
    ref,
    computed,
    watch,
    nextTick,
    setTimeout,
    clearTimeout,
    definePage: () => {},
    onLoad: () => {},
    onShow: (fn: () => void) => show.push(fn),
    onHide: (fn: () => void) => hide.push(fn),
    onMounted: () => {},
    onUnmounted: (fn: () => void) => cleanup.push(fn),
    onPageScroll: () => {},
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    useAccountStore: () => account,
    useLoginEntry: () => () => {},
    useAudioPlayback: () => ({ stop: vi.fn() }),
    usePreferenceStore: () => preferences,
    getCurrentInstance: () => null,
    progressDrawerCount,
    progressDrawerOpen,
    progressDrawerRequested,
    groupResumeEntries,
    getTrackLearningPriority,
    ...wordGroup,
    ...wordbookAccess,
    openWordbookUnlock,
    WORDBOOK_UNLOCK_ACTION: '使用兑换码',
    useWordEntryProgress,
    useWordReadingLike: () => ({ likeState: ref(null), previewLike: () => null, toggleLike: vi.fn() }),
    useAppHeaderScroll: () => ({ headerScrolled: ref(false), updateHeaderScroll: vi.fn() }),
    usePageBlurTransition: () => ({ motionAllowed: false, motionClasses: ref(['ctxa-motion-idle']), phase: motionPhase }),
    usePageCanvas: () => ref('background-color: #f1f2f0;'),
    bootstrapApplication: async () => {},
    needsWordbookSelection: () => false,
    getWordCardActionLabel,
    wordCardEntry,
    wordCardEntryPending,
    wordCardEntryUrl,
    uni: { navigateTo: navigate, getWindowInfo: () => ({ windowHeight: 820 }) },
  }))!
  return { api, progress, learning, snapshot, account, navigate, openWordbookUnlock, motionPhase, preferences, show: () => show.forEach(fn => fn()), hide: () => hide.forEach(fn => fn()) }
}

async function settle() {
  for (let i = 0; i < 8; i++)
    await nextTick()
}

describe('word cards read on demand', () => {
  const words = Array.from({ length: 240 }, (_, index) => `word-${index}`)

  it('reads only the group on screen, then the next group and the neighbours of an opened word', async () => {
    const { api, learning } = setup({ words, pending: true })
    const requested = () => learning.loadWordDetails.mock.lastCall![0].map(track => track.word)
    await settle()
    expect(requested()).toEqual(['word-0', 'word-1', 'word-2', 'word-3'])
    api.changeGroup(1)
    await settle()
    expect(requested()).toEqual(['word-4', 'word-5', 'word-6', 'word-7'])
    await api.openWord(3)
    await settle()
    // The opened word comes first.
    expect(requested()).toEqual(['word-7', 'word-8', 'word-6', 'word-9', 'word-5', 'word-4'])
  })
})

describe('word card loading presentation', () => {
  it.each(['enter', 'idle'] as const)('hands off inside the card when content arrives during %s', async (phase) => {
    const { api, show, learning, snapshot, progress, motionPhase } = setup({ empty: true, phase })
    const loading = deferred<typeof snapshot.value>()
    const entry = deferred<WordCardProgress>()
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    progress.mockReturnValueOnce(entry.promise)
    show()
    await settle()
    expect(api.learningViewState.value).toBe('loading')
    expect(api.learningHandoff.value).toBe(false)
    const word = { word: 'first', wordbookId: 'book', releaseId: 'release', releaseItemId: 'first', availability: 'available' }
    loading.resolve({ ...snapshot.value, wordTracks: [word], ready: true })
    await settle()
    expect(api.learningViewState.value).toBe('content')
    expect(api.learningHandoff.value).toBe(true)
    expect(motionPhase.value).toBe(phase)
    expect(api.currentWord.value.word).toBe('first')
    expect(api.entryDisplayLabel.value).toBe('正在同步学习状态…')
    expect(api.entryLoading.value).toBe(true)
    entry.resolve(practice)
    await settle()
    expect(api.entryDisplayLabel.value).toBe('继续学习 · 1 / 10 题')
    expect(api.entryLoading.value).toBe(false)
    expect(api.learningHandoff.value).toBe(true)
  })

  it('shows the wordbook name and count while the words are still loading', async () => {
    const { api, show, learning, snapshot } = setup({ empty: true })
    const loading = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    show()
    await settle()
    expect(api.fanWaiting.value).toBe(true)
    expect(api.fanRendered.value).toBe(true)
    // Unknown progress is never shown as a number.
    expect(api.overviewReady.value).toBe(false)
    snapshot.value = { ...snapshot.value, progressReady: true, progress: { completedWordCount: 12, vocabularyTotal: 120 } } as typeof snapshot.value
    await settle()
    expect(api.learningViewState.value).toBe('loading')
    expect(api.overviewReady.value).toBe(true)
    expect(api.overviewHandoff.value).toBe(true)
    loading.resolve({ ...snapshot.value, ready: true })
    await settle()
    // Nothing to deal: the blank cards stay only to fade under the drawing.
    expect(api.learningViewState.value).toBe('empty')
    expect(api.fanWaiting.value).toBe(false)
    expect(api.fanRendered.value).toBe(true)
    expect(api.overviewReady.value).toBe(false)
  })

  it('uses content directly when it is ready before entry', async () => {
    const { api, show, learning, snapshot, motionPhase } = setup({ empty: true, phase: 'prepared' })
    learning.loadLearning.mockResolvedValueOnce({
      ...snapshot.value,
      wordTracks: [{ word: 'first', wordbookId: 'book', releaseId: 'release', releaseItemId: 'first', availability: 'available' }],
      ready: true,
    })
    show()
    await settle()
    expect(api.learningViewState.value).toBe('content')
    expect(api.learningHandoff.value).toBe(false)
    motionPhase.value = 'enter'
    await settle()
    expect(api.learningHandoff.value).toBe(false)
  })

  it('does not present an empty result until the request succeeds', async () => {
    const { api, show, learning, snapshot } = setup({ empty: true })
    const loading = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    show()
    await settle()
    expect(api.learningViewState.value).toBe('loading')
    // The dock holds the shortcut's place only while the card is unknown.
    expect(wordCardEntryPending.value).not.toBeNull()
    loading.resolve({ ...snapshot.value, ready: true })
    await settle()
    expect(api.learningViewState.value).toBe('empty')
    expect(wordCardEntryPending.value).toBeNull()
  })

  it('distinguishes failure from empty and retries inside the waiting state', async () => {
    const { api, show, learning, snapshot } = setup({ empty: true })
    const loading = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    show()
    await settle()
    loading.reject(new Error('Unavailable'))
    await settle()
    expect(api.learningViewState.value).toBe('error')
    expect(api.learningPlaceholderDrawn.value).toBe(true)
    // No card to hang the drawer on: an open request is dropped at once.
    progressDrawerOpen.value = true
    expect(progressDrawerOpen.value).toBe(false)
    const retry = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(retry.promise)
    const retried = api.syncActiveWordbook(true)
    await settle()
    expect(api.learningViewState.value).toBe('loading')
    expect(api.learningHandoff.value).toBe(false)
    retry.resolve({ ...snapshot.value, ready: true })
    await retried
    await settle()
    expect(api.learningViewState.value).toBe('empty')
  })

  it('keeps a readable card during a background refresh and its failure', async () => {
    const { api, show, hide, learning, snapshot } = setup()
    show()
    await settle()
    const word = api.currentWord.value
    hide()
    const loading = deferred<typeof snapshot.value>()
    const previousSnapshot = snapshot.value
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    show()
    await settle()
    expect(api.learningViewState.value).toBe('content')
    expect(api.currentWord.value).toBe(word)
    expect(snapshot.value).toBe(previousSnapshot)
    expect(api.learningHandoff.value).toBe(false)
    loading.reject(new Error('Unavailable'))
    await settle()
    expect(api.learningViewState.value).toBe('content')
    expect(api.currentWord.value).toBe(word)
  })

  it('shows login instead of stale learning content when authentication expires', async () => {
    const { api, show, account } = setup()
    show()
    await settle()
    account.isAuthenticated.value = false
    await settle()
    expect(api.learningViewState.value).toBe('login')
    expect(api.currentWord.value).toBeNull()
    expect(wordCardEntry.value).toBeNull()
  })
})

describe('word card entry refresh', () => {
  it('keeps the confirmed review label throughout navigation away from the card', async () => {
    const { api, show, hide, progress, navigate, snapshot } = setup()
    progress.mockResolvedValueOnce(review)
    show()
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    api.startExam()
    expect(navigate).toHaveBeenCalledOnce()
    hide()
    await settle()
    expect(api.entryLoading.value).toBe(false)
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    snapshot.value = { ...snapshot.value }
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    expect(progress).toHaveBeenCalledOnce()
  })

  it('clears a hidden card label when the owning account changes', async () => {
    const { api, show, hide, progress, account } = setup()
    progress.mockResolvedValueOnce(review)
    show()
    await settle()
    hide()
    await settle()
    account.currentAccount.value = { id: 'another-owner' }
    await settle()
    expect(api.currentWordProgress.value).toBeNull()
  })

  it('waits for initial content and ignores unrelated snapshot publications', async () => {
    const { api, show, learning, snapshot, progress } = setup()
    snapshot.value.ready = false
    const loading = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(loading.promise)
    show()
    await settle()
    expect(api.entryLoading.value).toBe(true)
    expect(progress).not.toHaveBeenCalled()
    snapshot.value = { ...snapshot.value }
    api.currentIndex.value = 1
    await settle()
    expect(progress).not.toHaveBeenCalled()
    loading.resolve({ ...snapshot.value, ready: true })
    await settle()
    expect(progress).toHaveBeenCalledExactlyOnceWith({ wordbookId: 'book', word: 'second' })
    expect(api.examButtonLabel.value).toBe('继续学习 · 1 / 10 题')
    snapshot.value = { ...snapshot.value, progress: { ...snapshot.value.progress, completedWordCount: 1 } }
    await settle()
    expect(progress).toHaveBeenCalledOnce()
    expect(api.entryLoading.value).toBe(false)
  })

  it('preserves the label and preloads progress during the wordbook refresh on return', async () => {
    const { api, show, hide, learning, snapshot, progress, navigate } = setup()
    show()
    await settle()
    expect(api.examButtonLabel.value).toBe('继续学习 · 1 / 10 题')
    hide()
    await settle()
    const fresh = deferred<WordCardProgress>()
    const syncing = deferred<typeof snapshot.value>()
    learning.loadLearning.mockReturnValueOnce(syncing.promise)
    progress.mockReturnValueOnce(fresh.promise)
    show()
    await settle()
    expect(progress).toHaveBeenCalledTimes(2)
    expect(api.entryLoading.value).toBe(true)
    expect(api.examButtonLabel.value).toBe('继续学习 · 1 / 10 题')
    api.startExam()
    expect(navigate).not.toHaveBeenCalled()
    fresh.resolve(review)
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    expect(api.entryLoading.value).toBe(true)
    syncing.resolve(snapshot.value)
    await settle()
    expect(api.entryLoading.value).toBe(false)
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    expect(progress).toHaveBeenCalledTimes(2)
  })

  it('discards a preloaded result when synchronization changes the content release', async () => {
    const { api, show, learning, snapshot, progress } = setup()
    const syncing = deferred<typeof snapshot.value>()
    const old = deferred<WordCardProgress>()
    const fresh = deferred<WordCardProgress>()
    learning.loadLearning.mockReturnValueOnce(syncing.promise)
    progress.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    show()
    await settle()
    syncing.resolve({
      ...snapshot.value,
      wordTracks: snapshot.value.wordTracks.map(track => ({ ...track, releaseId: 'new-release' })),
    })
    await settle()
    old.resolve(practice)
    await settle()
    expect(api.currentWordProgress.value).toBeNull()
    expect(api.entryLoading.value).toBe(true)
    fresh.resolve(review)
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    expect(api.entryLoading.value).toBe(false)
  })

  it('uses a neutral action if refreshing a previously confirmed card fails', async () => {
    const { api, show, hide, progress } = setup()
    show()
    await settle()
    hide()
    await settle()
    progress.mockRejectedValueOnce(new Error('Unavailable'))
    show()
    await settle()
    expect(api.entryLoading.value).toBe(false)
    expect(api.examButtonLabel.value).toBe('进入练习')
  })

  it('batches a word switch and rejects the previous word response', async () => {
    const { api, show, progress } = setup()
    const old = deferred<WordCardProgress>()
    const current = deferred<WordCardProgress>()
    progress.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    show()
    await settle()
    api.currentIndex.value = 1
    await settle()
    expect(api.entryLoading.value).toBe(true)
    current.resolve(review)
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    old.resolve(practice)
    await settle()
    expect(api.examButtonLabel.value).toBe('继续复习 · 1 / 2 题')
    expect(progress).toHaveBeenCalledTimes(2)
  })

  it('offers a neutral entry after a failure, without retaining another word action', async () => {
    const { api, show, progress } = setup()
    progress.mockRejectedValueOnce(new Error('Unavailable'))
    show()
    await settle()
    expect(api.entryLoading.value).toBe(false)
    expect(api.examButtonLabel.value).toBe('进入练习')
  })

  it('rejects a response received after leaving or changing accounts', async () => {
    const { api, show, hide, progress, account } = setup()
    const pending = deferred<WordCardProgress>()
    progress.mockReturnValueOnce(pending.promise)
    show()
    await settle()
    hide()
    account.currentAccount.value = { id: 'another-owner' }
    await settle()
    pending.resolve(review)
    await settle()
    expect(api.currentWordProgress.value).toBeNull()
  })
})

describe('word groups on the home', () => {
  const ten = ['w0', 'w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w9']

  it('shows four words per group and loops groups in both directions', async () => {
    const { api, show } = setup({ words: ten })
    show()
    await settle()
    expect(api.fanCards.value.map((card: { word: string }) => card.word)).toEqual(['w0', 'w1', 'w2', 'w3'])
    api.changeGroup(-1)
    expect(api.fanCards.value.map((card: { word: string }) => card.word)).toEqual(['w8', 'w9'])
    api.changeGroup(1)
    expect(api.currentWord.value.word).toBe('w0')
  })

  it('moves word by word inside an opened card and carries the group across its edge', async () => {
    const { api, show } = setup({ words: ten })
    show()
    await settle()
    api.currentIndex.value = 3
    api.stepDetail(1)
    expect(api.currentWord.value.word).toBe('w4')
    expect(api.fanCards.value[0].word).toBe('w4')
    api.currentIndex.value = 9
    api.stepDetail(1)
    expect(api.currentWord.value.word).toBe('w0')
  })

  it('shuffles to another group only', async () => {
    const { api, show } = setup({ words: ten })
    show()
    await settle()
    const before = api.groupKey.value
    api.shuffleGroup()
    expect(api.groupKey.value).not.toBe(before)
    expect(api.currentIndex.value % 4).toBe(0)
  })

  it('returns to the last word seen in this wordbook after a cold start', async () => {
    const stored = new Map<string, unknown>()
    const first = setup({ words: ten, preferences: memoryPreferences(stored) })
    first.show()
    await settle()
    first.api.stepDetail(1)
    first.api.changeGroup(1)
    await settle()
    expect(first.api.currentWord.value.word).toBe('w4')

    const second = setup({ words: ten, preferences: memoryPreferences(stored) })
    second.show()
    await settle()
    expect(second.api.currentWord.value.word).toBe('w4')
    expect(second.api.fanCards.value.map((card: { word: string }) => card.word)).toEqual(['w4', 'w5', 'w6', 'w7'])
  })

  it('starts at the first group when the remembered word is gone', async () => {
    const stored = new Map<string, unknown>([['ctxa.preferences.v1', { lastWords: { book: { word: 'retired', releaseItemId: 'retired' } } }]])
    const { api, show } = setup({ words: ten, preferences: memoryPreferences(stored) })
    show()
    await settle()
    expect(api.currentWord.value.word).toBe('w0')
  })
})

describe('trial-only paid wordbook on the home', () => {
  const twelve = Array.from({ length: 12 }, (_, index) => `w${index}`)

  it('deals the trial words in whole groups, then the unlock card alone', async () => {
    const { api, show, openWordbookUnlock } = setup({ words: twelve, locked: ['w12', 'w13'] })
    show()
    await settle()
    api.changeGroup(-1)
    expect(api.fanCards.value).toEqual([expect.objectContaining({
      key: 'unlock',
      unlock: { remainingWordCount: 2, trialWordCount: 12, action: '使用兑换码' },
    })])
    expect(api.currentWord.value.word).toBe('w11')
    await api.openWord(0)
    expect(openWordbookUnlock).toHaveBeenCalledWith('book')
    api.changeGroup(1)
    expect(api.fanCards.value.map((card: { word: string }) => card.word)).toEqual(['w0', 'w1', 'w2', 'w3'])
  })

  it('re-deals the unlock position as the next words once the wordbook is unlocked', async () => {
    const { api, show, snapshot } = setup({ words: twelve, locked: ['w12', 'w13'] })
    show()
    await settle()
    api.changeGroup(-1)
    snapshot.value = {
      ...snapshot.value,
      wordbooks: [{ id: 'book', accessTier: 'paid', learnable: 'all', trialWordCount: 12 }],
      wordTracks: [...twelve, 'w12', 'w13'].map(word => ({ word, wordbookId: 'book', releaseId: 'release', releaseItemId: word, availability: 'available' })),
      lockedWords: [],
    }
    await settle()
    expect(api.fanCards.value.map((card: { word: string }) => card.word)).toEqual(['w12', 'w13'])
  })

  it('resumes at the unlock card when the remembered word is locked again', async () => {
    const stored = new Map<string, unknown>([['ctxa.preferences.v1', { lastWords: { book: { word: 'w13', releaseItemId: 'w13' } } }]])
    const { api, show } = setup({ words: twelve, locked: ['w12', 'w13'], preferences: memoryPreferences(stored) })
    show()
    await settle()
    expect(api.fanCards.value.map((card: { key: string }) => card.key)).toEqual(['unlock'])
  })
})

describe('word actions while swiping', () => {
  it('shows a word\'s known action at once when coming back to it, and forgets it on hide', async () => {
    const { api, show, hide, progress } = setup({ words: ['w0', 'w1', 'w2'] })
    show()
    await settle()
    expect(api.entryDisplayLabel.value).toBe('继续学习 · 1 / 10 题')
    api.stepDetail(1)
    await settle()
    const pending = deferred<WordCardProgress>()
    progress.mockReturnValueOnce(pending.promise)
    api.stepDetail(-1)
    await nextTick()
    expect(api.entryLoading.value).toBe(false)
    expect(api.entryDisplayLabel.value).toBe('继续学习 · 1 / 10 题')
    pending.resolve(review)
    await settle()
    expect(api.examButtonLabel.value).not.toBe('继续学习 · 1 / 10 题')

    hide()
    show()
    api.stepDetail(1)
    await nextTick()
    expect(api.entryDisplayLabel.value).toBe('正在同步学习状态…')
  })
})
