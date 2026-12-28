import type { LearningDataSnapshot, LearningGrowthSummary, TodaySummary } from '@/data/learning'
import type { GoalPlan } from '@/domain/goal-plan'
import type { ResumeTarget } from '@/domain/resume'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { useAccountResource } from '@/composables/useAccountResource'
import { formatLocalDate } from '@/data/learning'
import { goalPlanRows } from '@/domain/goal-plan'
import * as today from '@/domain/today'

const script = readFileSync('src/pages/today/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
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
const plan: GoalPlan = { onboarding: 'completed', date: '2026-11-06', timezone: 'Asia/Shanghai', enabled: true, targets: { questions: 10, minutes: 15, words: 3 }, progress: { questions: 2, seconds: 120, words: 0 }, achievement: null }
const summary: TodaySummary = { date: plan.date, handledQuestionCount: 2, xpGranted: 8, pointsGranted: 0, wordbooks: [] }

function setup(initial: Partial<LearningDataSnapshot> = {}) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const snapshot = ref({ goalPlan: null, goalPlanReady: false, growth: null, growthReady: false, wordbooks: [], activeWordbookId: 'toefl', ...initial } as unknown as LearningDataSnapshot)
  const account = { currentAccount: ref({ id: 'first' }), isAuthenticated: ref(true), privacyRequired: ref(false), sessionConfirmation: ref('confirmed') }
  const openLegacy = vi.fn()
  const navigateTo = vi.fn()
  const switchTab = vi.fn()
  const openPlan = vi.fn()
  const learning = {
    loadGoalPlan: vi.fn(async () => {
      snapshot.value = { ...snapshot.value, goalPlan: plan, goalPlanReady: true }
      return snapshot.value
    }),
    loadGrowth: vi.fn(async () => {
      snapshot.value = { ...snapshot.value, growthReady: true, growth: { daily: { date: plan.date, handledQuestionCount: 2, goalQuestionCount: 10, goalReached: false } } as LearningGrowthSummary }
      return snapshot.value
    }),
    loadProgress: vi.fn(async () => snapshot.value),
    getResumeTarget: vi.fn(async (): Promise<ResumeTarget | null> => null),
    getTodaySummary: vi.fn<() => Promise<TodaySummary | null>>(async () => summary),
  }
  const api = scope.run(() => runInNewContext(`${compiled}\n({syncToday, retryGoal, editGoal, goal, goalWaiting, goalFailed, summaryWaiting, summaryResource, growthResource, planResource, todaySummary, dayRevision, practiceText, startPractice})`, {
    ...today,
    ref,
    computed,
    watch,
    useAccountResource,
    formatLocalDate,
    goalPlanRows,
    TODAY_GROWTH_DELAY_MS: 200,
    useTodayProgressGrowth: () => ({ lit: ref(0), grownFrom: ref(0), displayed: ref(null) }),
    uni: { navigateTo, switchTab },
    showToast: () => {},
    definePage: () => {},
    onLoad: () => {},
    onShow: () => {},
    onPageScroll: () => {},
    useAccountStore: () => account,
    useLoginEntry: () => () => {},
    useLearningData: () => learning,
    useLearningSnapshot: () => snapshot,
    usePageCanvas: () => ref('background-color: #f1f2f0;'),
    useDailyGoalEditor: () => ({ reset() {}, openEditor: openLegacy }),
    useGoalPlanEditor: () => ({ reset() {}, show: openPlan }),
    usePageBlurTransition: () => ({ motionClasses: ref([]), leave: (go: (fail: () => void) => void) => go(() => {}), motionAllowed: true }),
    useAppHeaderScroll: () => ({}),
    bootstrapApplication: async () => {},
  }))!
  return { api, learning, snapshot, account, openLegacy, openPlan, navigateTo, switchTab }
}
async function settle() {
  for (let i = 0; i < 12; i++) await nextTick()
}

describe('today loading orchestration', () => {
  it('does not seed a newly created page with a prior-day plan or growth', () => {
    const { api } = setup({
      goalPlanReady: true,
      goalPlan: { ...plan, date: '2000-01-01' },
      growthReady: true,
      growth: { daily: { date: '2000-01-01', handledQuestionCount: 99, goalQuestionCount: 10, goalReached: true } } as LearningGrowthSummary,
    })
    expect(api.goal.value).toBeNull()
    expect(api.goalWaiting.value).toBe(true)
    expect(api.growthResource.ready.value).toBe(false)
  })

  it('uses a same-day confirmed plan immediately while it refreshes', () => {
    const { api } = setup({ goalPlanReady: true, goalPlan: { ...plan, date: formatLocalDate(new Date()) } })
    expect(api.goal.value).toMatchObject({ valueText: '2' })
    expect(api.goalWaiting.value).toBe(false)
  })
  it('does not treat growth arriving before the plan as a confirmed legacy goal', async () => {
    const { api, learning, openLegacy, openPlan } = setup()
    const pendingPlan = deferred<LearningDataSnapshot>()
    learning.loadGoalPlan.mockReturnValueOnce(pendingPlan.promise)
    const loading = api.syncToday()
    await settle()
    expect(api.goal.value).toBeNull()
    expect(api.goalWaiting.value).toBe(true)
    api.editGoal()
    expect(openLegacy).not.toHaveBeenCalled()
    pendingPlan.reject(new Error('offline'))
    await loading
    expect(api.goalFailed.value).toBe(true)
    expect(api.goalWaiting.value).toBe(false)
    api.editGoal()
    expect(openLegacy).not.toHaveBeenCalled()
    await api.planResource.load()
    api.editGoal()
    expect(openPlan).toHaveBeenCalledOnce()
  })

  it('allows a failed plan to recover independently while growth is still pending', async () => {
    const { api, learning } = setup()
    const pendingGrowth = deferred<LearningDataSnapshot>()
    learning.loadGoalPlan.mockRejectedValueOnce(new Error('offline'))
    learning.loadGrowth.mockReturnValueOnce(pendingGrowth.promise)
    const loading = api.syncToday()
    await settle()
    expect(api.goalWaiting.value).toBe(false)
    expect(api.goalFailed.value).toBe(true)
    api.retryGoal()
    await settle()
    expect(api.goal.value).toMatchObject({ valueText: '2' })
    expect(api.growthResource.loading.value).toBe(true)
    pendingGrowth.resolve({} as LearningDataSnapshot)
    await loading
  })

  it('opens the legacy editor only after confirming a legacy plan and its growth', async () => {
    const { api, learning, snapshot, openLegacy } = setup()
    learning.loadGoalPlan.mockImplementationOnce(async () => {
      snapshot.value = { ...snapshot.value, goalPlan: { ...plan, mode: 'legacy', targets: null, onboarding: 'exempt' }, goalPlanReady: true }
      return snapshot.value
    })
    await api.syncToday()
    expect(api.goal.value).toMatchObject({ valueText: '2' })
    api.editGoal()
    expect(openLegacy).toHaveBeenCalledOnce()
  })
  it('settles the arc before optional growth and retries a failed summary while growth is pending', async () => {
    const { api, learning } = setup()
    const growth = deferred<LearningDataSnapshot>()
    learning.loadGrowth.mockReturnValueOnce(growth.promise)
    learning.getTodaySummary.mockRejectedValueOnce(new Error('offline'))
    const loading = api.syncToday()
    await settle()
    expect(api.goal.value).toMatchObject({ valueText: '2' })
    expect(api.goalWaiting.value).toBe(false)
    expect(api.summaryWaiting.value).toBe(false)
    expect(api.summaryResource.failed.value).toBe(true)
    await api.summaryResource.load()
    expect(api.todaySummary.value).toEqual(summary)
    expect(api.growthResource.loading.value).toBe(true)
    growth.resolve({} as LearningDataSnapshot)
    await loading
  })

  it('keeps confirmed daily summary during refresh failure', async () => {
    const { api, learning } = setup()
    await api.syncToday()
    learning.getTodaySummary.mockRejectedValueOnce(new Error('offline'))
    const refresh = api.syncToday()
    expect(api.todaySummary.value).toEqual(summary)
    expect(api.summaryWaiting.value).toBe(false)
    await refresh
    expect(api.todaySummary.value).toEqual(summary)
  })

  it('does not show a prior-day summary against a newly confirmed goal date', async () => {
    const { api, snapshot } = setup()
    await api.syncToday()
    snapshot.value = { ...snapshot.value, goalPlan: { ...plan, date: '2026-11-07' } }
    expect(api.todaySummary.value).toBeNull()
    api.dayRevision.value++
    expect(api.summaryWaiting.value).toBe(true)
    expect(api.goal.value).toBeNull()
  })

  it('leads to the home on a day without practice, or continues the unfinished group', async () => {
    const { api, learning, navigateTo, switchTab } = setup()
    await api.syncToday()
    expect(api.practiceText.value).toBe('去练习')
    api.startPractice()
    expect(switchTab.mock.calls[0][0].url).toBe('/pages/index')

    learning.getResumeTarget.mockResolvedValueOnce({ wordbookId: 'toefl', word: 'prized', questionNumber: 3, questionTotal: 5 })
    await api.syncToday()
    expect(api.practiceText.value).toBe('继续练 prized')
    api.startPractice()
    expect(navigateTo.mock.calls[0][0].url).toBe('/pages/session/index?word=prized&wordbook=toefl')
  })

  it('does not offer an unfinished group of another wordbook', async () => {
    const { api, learning, snapshot } = setup()
    learning.getResumeTarget.mockResolvedValueOnce({ wordbookId: 'toefl', word: 'prized', questionNumber: 3, questionTotal: 5 })
    await api.syncToday()
    snapshot.value = { ...snapshot.value, activeWordbookId: 'ielts' }
    expect(api.practiceText.value).toBe('去练习')
  })

  it('clears old account facts and ignores its late summary', async () => {
    const { api, learning, account } = setup()
    const old = deferred<TodaySummary>()
    learning.getTodaySummary.mockReturnValueOnce(old.promise)
    const loading = api.syncToday()
    await settle()
    account.currentAccount.value = { id: 'second' }
    await settle()
    old.resolve({ ...summary, xpGranted: 999 })
    await loading
    await settle()
    expect(api.todaySummary.value?.xpGranted).not.toBe(999)
  })
})
