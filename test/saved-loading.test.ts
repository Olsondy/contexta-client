import type { LearningDataSnapshot } from '@/data/learning'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, ref, watch } from 'vue'
import { createFixtureLearningRepository, createLearningDataFacade } from '@/data/learning'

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
  const api = scope.run(() => runInNewContext(`${compiled}\n({loadBookmarks, savedViewState, savedGroups, hasUnrenderableBookmarks, loading, contentSettled})`, {
    ref,
    computed,
    watch,
    definePage: () => {},
    onLoad: () => {},
    onShow: () => {},
    onPageScroll: () => {},
    useAccountStore: () => account,
    useLoginEntry: () => () => {},
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    usePageCanvas: () => ref('background-color: #f1f2f0;'),
    usePageBlurTransition: () => ({ motionClasses: ref([]) }),
    useAppHeaderScroll: () => ({}),
    bootstrapApplication: async () => {},
  }))!
  return { api, learning, repository, snapshot }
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
