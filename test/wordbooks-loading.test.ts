import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { createFixtureLearningRepository, createLearningDataFacade } from '@/data/learning'
import { wordbookAccessBadge } from '@/domain/wordbook-access'
import { getWordbookDefinition } from '@/domain/wordbooks'

const script = readFileSync('src/pages/wordbooks/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

async function setup(cached: boolean, activeWordbookId: string | null = 'toefl') {
  const repository = createFixtureLearningRepository({ activeWordbookId })
  const learning = createLearningDataFacade({ repository })
  if (cached)
    await learning.loadWordbooks()
  const snapshot = ref(learning.getSnapshot())
  cleanup.push(learning.subscribe(value => snapshot.value = value))
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  let finishBootstrap!: () => void
  const bootstrap = new Promise<void>((resolve) => {
    finishBootstrap = resolve
  })
  const api = scope.run(() => runInNewContext(`${compiled}\n({loadWordbooks, pageStatus, selectedWordbook, actionLabel, actionAriaLabel, activeWordbookStatusLabel, selectWordbook})`, {
    ref,
    computed,
    watch,
    nextTick,
    definePage: () => {},
    usePageCanvas: () => ref(''),
    onLoad: () => {},
    onShow: () => {},
    onUnmounted: () => {},
    onMounted: () => {},
    onResize: () => {},
    onPageScroll: () => {},
    useAccountStore: () => ({ currentAccount: ref({ id: 'first' }), isAuthenticated: ref(true), privacyRequired: ref(false) }),
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    usePageEntranceMotion: () => ({ motionAllowed: false, pageEntering: ref(false) }),
    useAppHeaderScroll: () => ({}),
    getWordbookDefinition,
    wordbookAccessBadge,
    bootstrapApplication: () => bootstrap,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  }))!
  return { api, repository, finishBootstrap }
}

describe('wordbook action on entry', () => {
  it('shows the current book and confirmed action before a slow refresh finishes', async () => {
    const { api, finishBootstrap } = await setup(true)
    const loading = api.loadWordbooks()
    expect(api.pageStatus.value).toBe('ready')
    expect(api.selectedWordbook.value.id).toBe('toefl')
    expect(api.actionLabel.value).toBe('继续学习')
    expect(api.activeWordbookStatusLabel.value).toBe('正在学习 · 托福词汇')
    finishBootstrap()
    await loading
    expect(api.actionLabel.value).toBe('继续学习')
  })

  it('keeps the skeleton until both the list and current book arrive on a cold entry', async () => {
    const { api, repository, finishBootstrap } = await setup(false)
    const current = await repository.getActiveWordbookId()
    let finishActive!: (value: string | null) => void
    vi.spyOn(repository, 'getActiveWordbookId').mockImplementationOnce(() => new Promise((resolve) => {
      finishActive = resolve
    }))
    const loading = api.loadWordbooks()
    finishBootstrap()
    await vi.waitFor(() => expect(finishActive).toBeTypeOf('function'))
    expect(api.pageStatus.value).toBe('loading')
    finishActive(current)
    await loading
    expect(api.pageStatus.value).toBe('ready')
    expect(api.selectedWordbook.value.id).toBe('toefl')
    expect(api.actionLabel.value).toBe('继续学习')
  })

  it('preserves a user preview and its per-book action across a refresh', async () => {
    const { api, finishBootstrap } = await setup(true)
    api.selectWordbook(0)
    const expected = '切换到雅思词汇 · 开始学习'
    const loading = api.loadWordbooks()
    expect(api.actionLabel.value).toBe(expected)
    finishBootstrap()
    await loading
    expect(api.actionLabel.value).toBe(expected)
    expect(api.activeWordbookStatusLabel.value).toBe('正在学习 · 托福词汇')
  })

  it('retains the confirmed action when a background refresh fails', async () => {
    const { api, repository, finishBootstrap } = await setup(true)
    vi.spyOn(repository, 'listWordbooks').mockRejectedValueOnce(new Error('offline'))
    const loading = api.loadWordbooks()
    expect(api.actionLabel.value).toBe('继续学习')
    finishBootstrap()
    await loading
    expect(api.pageStatus.value).toBe('ready')
    expect(api.actionLabel.value).toBe('继续学习')
  })

  it('shows the selection action when no current book is confirmed', async () => {
    const { api, finishBootstrap } = await setup(true, null)
    const loading = api.loadWordbooks()
    expect(api.actionLabel.value).toBe('选择雅思词汇 · 开始学习')
    finishBootstrap()
    await loading
    expect(api.actionLabel.value).toBe('选择雅思词汇 · 开始学习')
  })
})
