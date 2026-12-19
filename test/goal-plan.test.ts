import type { GoalAnswer, GoalTargets } from '@/domain/goal-plan'
import { describe, expect, it, vi } from 'vitest'
import { createFixtureLearningRepository, createLearningDataFacade } from '@/data/learning'
import { createFixtureGoalPlan } from '@/data/learning/fixture-goal-plan'
import { goalPlanRows, goalPlanStatus, validGoalTargets } from '@/domain/goal-plan'
import { createGoalAnswerDraft } from '@/services/goal-answer-draft'

const at = new Date('2026-10-16T04:00:00Z')
const small = { questions: 1, minutes: 1, words: 1 }
const keys: GoalAnswer[] = ['A', 'B', 'C', 'D']

describe('three-part goal capability', () => {
  it('uses both answers for all initial Mock combinations and saves a copy', async () => {
    const expected = [[15, 15, 25, 25], [15, 25, 25, 60], [15, 25, 60, 120], [25, 60, 120, 120]]
    for (const [i, schedule] of keys.entries()) {
      for (const [j, intensity] of keys.entries()) {
        const { port } = createFixtureGoalPlan(() => at)
        const plan = await port.submitAnswers({ schedule, intensity })
        expect(plan).toMatchObject({ onboarding: 'completed', enabled: true, targets: { minutes: expected[i][j] } })
        plan.targets!.minutes = 999
        expect((await port.read()).targets!.minutes).toBe(expected[i][j])
      }
    }
  })

  it('counts questions and complete practice/review words once, unions time, and requires all three', async () => {
    const goals = createFixtureGoalPlan(() => at)
    await goals.port.submitAnswers({ schedule: 'A', intensity: 'A' })
    await goals.port.update(small, true)
    goals.record('q1', 'word', false)
    goals.record('q1', 'word', true)
    goals.record('q2', 'word', true)
    expect((await goals.port.read()).achievement).toBeNull()
    await goals.port.reportTime({ sessionId: 'practice', startedAt: +at - 60000, endedAt: +at - 10000 })
    const plan = await goals.port.reportTime({ sessionId: 'review', startedAt: +at - 30000, endedAt: +at })
    expect(plan.progress).toEqual({ questions: 2, words: 1, seconds: 60 })
    expect(plan.achievement).toEqual({ at: at.toISOString(), reason: 'practice' })
    expect(goalPlanRows(plan).every(row => row.reached)).toBe(true)
    const raised = await goals.port.update({ ...small, words: 3 }, true)
    expect(goalPlanStatus(raised)).toBe('今日已达成 · 当前目标已调整')
    expect((await goals.port.update(small, false)).achievement).toEqual(plan.achievement)
  })

  it('accumulates while off, records reopening without practice celebration, and restores storage', async () => {
    let stored = ''
    const persistence = { read: () => stored, write: (value: string) => {
      stored = value
      return true
    } }
    const goals = createFixtureGoalPlan(() => at, persistence)
    await goals.port.submitAnswers({ schedule: 'B', intensity: 'C' })
    await goals.port.update(small, false)
    goals.record('q1', 'word', true)
    await goals.port.reportTime({ sessionId: 's', startedAt: +at - 60000, endedAt: +at })
    expect((await goals.port.read()).achievement).toBeNull()
    const restored = createFixtureGoalPlan(() => at, persistence)
    const plan = await restored.port.update(small, true)
    expect(plan).toMatchObject({ onboarding: 'completed', progress: { questions: 1, words: 1, seconds: 60 }, achievement: { reason: 'reenabled' } })
  })

  it('resets current day and clips an overnight Mock interval without inventing historical records', async () => {
    let now = new Date('2026-10-16T15:59:00Z')
    const goals = createFixtureGoalPlan(() => now)
    await goals.port.submitAnswers({ schedule: 'A', intensity: 'A' })
    goals.record('q1', 'word', true)
    now = new Date('2026-10-16T16:01:00Z')
    const plan = await goals.port.reportTime({ sessionId: 's', startedAt: +now - 120000, endedAt: +now })
    expect(plan).toMatchObject({ date: '2026-10-17', progress: { questions: 0, words: 0, seconds: 60 }, achievement: null })
    expect(validGoalTargets({} as GoalTargets)).toBe(false)
    await expect(goals.port.update({ ...small, minutes: 1.5 }, true)).rejects.toThrow()
  })

  it('leaves unsupported repositories on their legacy path without making new requests', async () => {
    const repository = createFixtureLearningRepository()
    delete repository.goalPlan
    const learning = createLearningDataFacade({ repository })
    expect(await learning.loadGoalPlan()).toMatchObject({ goalPlan: null, goalPlanReady: true })
    await expect(learning.submitGoalAnswers({ schedule: 'A', intensity: 'B' })).rejects.toThrow('暂不支持')
  })

  it('serializes reads and edits, recovers after rejection, and isolates repository changes', async () => {
    const repository = createFixtureLearningRepository()
    const learning = createLearningDataFacade({ repository })
    let release!: () => void
    const gate = new Promise<void>(resolve => release = resolve)
    const original = repository.goalPlan!.read
    vi.spyOn(repository.goalPlan!, 'read').mockImplementationOnce(async () => {
      await gate
      return original()
    })
    const reading = learning.loadGoalPlan()
    const writing = learning.submitGoalAnswers({ schedule: 'D', intensity: 'D' })
    release()
    await Promise.all([reading, writing])
    expect(learning.getSnapshot().goalPlan!.targets!.minutes).toBe(120)
    vi.spyOn(repository.goalPlan!, 'update').mockRejectedValueOnce(new Error('offline'))
    await expect(learning.updateGoalPlan(small, true)).rejects.toThrow('offline')
    await learning.updateGoalPlan(small, true)
    const old = learning.updateGoalPlan({ ...small, words: 7 }, true)
    await learning.replaceRepository(createFixtureLearningRepository(), { refresh: false })
    await expect(old).rejects.toThrow('账户已切换')
    expect((await learning.loadGoalPlan()).goalPlan!.targets).toBeNull()
  })
})

describe('onboarding drafts and foreground intervals', () => {
  it('isolates drafts by account and ignores malformed answers', () => {
    const store = new Map<string, unknown>()
    const storage = { getStorageSync: (key: string) => store.get(key), setStorageSync: (key: string, value: unknown) => store.set(key, value) }
    const a = createGoalAnswerDraft(storage, 'a')
    a.write({ schedule: 'C' })
    expect(a.read()).toEqual({ schedule: 'C', intensity: undefined })
    expect(createGoalAnswerDraft(storage, 'b').read()).toEqual({})
    storage.setStorageSync('ctxa.goal-answer-draft.v1.a', { schedule: 'unknown', intensity: 'B' })
    expect(a.read()).toEqual({ schedule: undefined, intensity: 'B' })
  })
})
