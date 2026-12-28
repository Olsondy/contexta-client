import type { LearningDataSnapshot } from '@/data/learning'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { useWordEntryProgress } from '@/composables/useWordEntryProgress'
import { wordCardEntryUrl } from '@/composables/wordCardEntry'
import { createFixtureLearningRepository, createLearningDataFacade } from '@/data/learning'
import { getTrackLearningPriority } from '@/domain/learning-content'
import { getWordCardActionLabel } from '@/domain/word-card'
import { stepWordIndex } from '@/domain/word-group'
import { isLockedWord } from '@/domain/wordbook-access'

const script = readFileSync('src/pages/saved/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

async function setup(cached = false) {
  const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl' })
  const learning = createLearningDataFacade({ repository })
  if (cached)
    await learning.loadBookmarks()
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const snapshot = ref(learning.getSnapshot())
  cleanup.push(learning.subscribe(value => snapshot.value = value))
  const account = { currentAccount: ref({ id: 'first' }), isAuthenticated: ref(true), privacyRequired: ref(false), sessionConfirmation: ref('confirmed') }
  const show: (() => void)[] = []
  const hide: (() => void)[] = []
  const toast = vi.fn()
  const navigateTo = vi.fn()
  const unlock = vi.fn()
  const query = { in: () => query, select: () => query, boundingClientRect: (done: (rect: unknown) => void) => ({ exec: () => done({ left: 18, top: 200, width: 339, height: 104 }) }) }
  const api = scope.run(() => runInNewContext(`${compiled}\n({loadBookmarks, savedViewState, savedGroups, hasUnrenderableBookmarks, loading, contentSettled, toggleSaved, isSaved, openRow, closeDetail, stepDetail, startPractice, currentTrack, detailShown, detailFrame, practiceLabel})`, {
    ref,
    computed,
    watch,
    definePage: () => {},
    onLoad: () => {},
    onShow: (fn: () => void) => show.push(fn),
    onHide: (fn: () => void) => hide.push(fn),
    onUnmounted: () => {},
    getCurrentInstance: () => null,
    nextTick,
    uni: { createSelectorQuery: () => query, getWindowInfo: () => ({ windowHeight: 800 }), navigateTo },
    showToast: toast,
    getAccountOperationMessage: (_error: unknown, fallback: string) => fallback,
    useAudioPlayback: () => ({ stop() {}, state: { id: null, status: 'idle' } }),
    useWordReadingLike: () => ({ likeState: ref(null), previewLike: () => null, toggleLike() {} }),
    useWordEntryProgress,
    wordCardEntryUrl,
    getTrackLearningPriority,
    getWordCardActionLabel,
    stepWordIndex,
    isLockedWord,
    openWordbookUnlock: unlock,
    onPageScroll: () => {},
    useAccountStore: () => account,
    useLoginEntry: () => () => {},
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    usePageCanvas: () => ref('background-color: #f1f2f0;'),
    usePageBlurTransition: () => ({ motionClasses: ref([]), motionAllowed: true }),
    useAppHeaderScroll: () => ({}),
    bootstrapApplication: async () => {},
  }))!
  return { api, learning, repository, snapshot, toast, navigateTo, unlock, show: () => show.forEach(fn => fn()), hide: () => hide.forEach(fn => fn()) }
}

describe('saved facts and content arrival', () => {
  it('keeps the first-load skeleton when bookmark facts arrive before word content', async () => {
    const { api, repository, snapshot } = await setup()
    const tracks = await repository.listWordTracks()
    let resolve!: (value: LearningDataSnapshot['wordTracks']) => void
    vi.spyOn(repository, 'listWordTracks').mockImplementationOnce(() => new Promise((done) => {
      resolve = done
    }))
    const loading = api.loadBookmarks()
    await vi.waitFor(() => expect(snapshot.value.bookmarksReady).toBe(true))
    expect(api.hasUnrenderableBookmarks.value).toBe(true)
    expect(api.savedViewState.value).toBe('loading')
    resolve(tracks)
    await loading
    expect(api.savedViewState.value).toBe('list')
    expect(api.savedGroups.value.length).toBeGreaterThan(0)
  })

  it('keeps existing rows when refreshed bookmark facts include a slow or unavailable new word', async () => {
    const { api, repository, snapshot } = await setup(true)
    const previous = api.savedGroups.value.flatMap((group: { items: { word: string }[] }) => group.items.map(item => item.word))
    vi.spyOn(repository, 'listBookmarks').mockResolvedValue([...snapshot.value.bookmarks, { wordbookId: 'toefl', word: 'new-word', createdAt: new Date().toISOString() }])
    let reject!: (reason: Error) => void
    vi.spyOn(repository, 'listWordTracks').mockImplementationOnce(() => new Promise((_done, fail) => {
      reject = fail
    }))
    const loading = api.loadBookmarks()
    await vi.waitFor(() => expect(api.hasUnrenderableBookmarks.value).toBe(true))
    expect(api.savedViewState.value).toBe('list')
    expect(api.loading.value).toBe(true)
    reject(new Error('offline'))
    await loading
    expect(api.savedViewState.value).toBe('list')
    expect(api.savedGroups.value.flatMap((group: { items: { word: string }[] }) => group.items.map(item => item.word))).toEqual(previous)
    expect(api.contentSettled.value).toBe(true)
    await api.loadBookmarks(true)
    expect(api.savedViewState.value).toBe('list')
  })

  it('shows content failure only after first loading has settled and recovers on retry', async () => {
    const { api, repository } = await setup()
    vi.spyOn(repository, 'listWordTracks').mockRejectedValueOnce(new Error('offline'))
    await api.loadBookmarks()
    expect(api.savedViewState.value).toBe('error')
    await api.loadBookmarks(true)
    expect(api.savedViewState.value).toBe('list')
  })

  it('retains a confirmed empty result when a refresh fails', async () => {
    const { api, repository } = await setup()
    vi.spyOn(repository, 'listBookmarks').mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'))
    await api.loadBookmarks()
    expect(api.savedViewState.value).toBe('empty')
    await api.loadBookmarks()
    expect(api.savedViewState.value).toBe('empty')
  })
})

function rows(api: { savedGroups: { value: { items: { word: string }[] }[] } }) {
  return api.savedGroups.value.flatMap(group => group.items.map(item => item.word))
}

describe('removing a saved word', () => {
  it('keeps the row in place, restores it with the same heart, and drops it only after leaving', async () => {
    const { api, snapshot, toast, hide } = await setup(true)
    const before = rows(api)
    const { word, wordbookId } = snapshot.value.bookmarks[0]
    const removing = api.toggleSaved(word, wordbookId, true)
    expect(api.isSaved(word)).toBe(false)
    await removing
    expect(snapshot.value.bookmarks.some(bookmark => bookmark.word === word)).toBe(false)
    expect(rows(api)).toEqual(before)
    expect(toast).toHaveBeenLastCalledWith('已取消收藏')

    await api.toggleSaved(word, wordbookId, true)
    expect(api.isSaved(word)).toBe(true)
    expect(rows(api)).toEqual(before)

    await api.toggleSaved(word, wordbookId, true)
    hide()
    expect(rows(api)).toEqual(before.filter(item => item !== word))
  })

  it('returns the heart when the change was not saved', async () => {
    const { api, repository, snapshot, toast } = await setup(true)
    const { word, wordbookId } = snapshot.value.bookmarks[0]
    vi.spyOn(repository, 'setBookmark').mockRejectedValueOnce(new Error('offline'))
    await api.toggleSaved(word, wordbookId, true)
    expect(api.isSaved(word)).toBe(true)
    expect(toast).toHaveBeenLastCalledWith('收藏未保存，请稍后重试。', 'error')
  })
})

describe('opening a saved word', () => {
  it('shows the word from its row and starts practice only from the card', async () => {
    const { api, snapshot, navigateTo, show } = await setup(true)
    show()
    const item = api.savedGroups.value[0].items[0]
    api.openRow(item.word, item.track.wordbookId)
    await vi.waitFor(() => expect(api.detailShown.value).toBe(true))
    expect(navigateTo).not.toHaveBeenCalled()
    expect(api.currentTrack.value.word).toBe(item.word)
    expect(api.detailFrame.value).toMatchObject({ centerY: 252, width: 339, rotate: 0 })
    await vi.waitFor(() => expect(api.practiceLabel.value).not.toBe('正在同步学习状态…'))
    api.startPractice()
    expect(navigateTo.mock.calls[0][0].url).toContain(`word=${encodeURIComponent(item.word)}`)
    await api.closeDetail()
    expect(api.detailShown.value).toBe(false)
    expect(snapshot.value.bookmarks.length).toBeGreaterThan(0)
  })

  it('still leads a locked word to the page that grants access', async () => {
    const { api, snapshot, unlock } = await setup(true)
    const { word, wordbookId } = snapshot.value.bookmarks[0]
    snapshot.value = { ...snapshot.value, lockedWords: [{ word, wordbookId }] as LearningDataSnapshot['lockedWords'] }
    api.openRow(word, wordbookId)
    expect(unlock).toHaveBeenCalledWith(wordbookId)
    expect(api.detailShown.value).toBe(false)
  })
})
