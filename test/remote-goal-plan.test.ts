import type { ServerOperationResponse } from '@/api/generated/server-api'
import type { LearningRemoteRequest, LearningRemoteTransport } from '@/data/learning'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HttpRequestError } from '@/api/request'
import { createLearningDataFacade, createRemoteLearningRepository } from '@/data/learning'
import { createRemoteGoalPlan, GOAL_API_PATHS } from '@/data/learning/remote-goal-plan'
import { goalPlanStatus, validGoalTargets } from '@/domain/goal-plan'

const fixtures = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')).fixtures as Array<{ name: string, body: unknown }>
function fixture<T>(name: string): T {
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`Missing fixture ${name}`)
  return structuredClone(found.body) as T
}
const targets = { questions: 12, minutes: 15, words: 3 }
const answer = { schedule: 'A', intensity: 'B' } as const
function setup(responseName: string) {
  const calls: LearningRemoteRequest[] = []
  const transport: LearningRemoteTransport = { request: async <T>(request: LearningRemoteRequest) => {
    calls.push(request)
    return fixture<T>(responseName)
  } }
  const repository = createRemoteLearningRepository(transport, { createId: () => 'command-1' })
  return { repository, calls, transport }
}

describe('aPI 8.1 goal plans through the authenticated repository', () => {
  it.each(['required', 'exempt'])('reads %s without upgrading a legacy account', async (state) => {
    const { repository, calls } = setup(`goal-plan-${state}`)
    const learning = createLearningDataFacade({ repository })
    expect((await learning.loadGoalPlan()).goalPlan).toMatchObject({ onboarding: state, mode: 'legacy', targets: null, achievedByRequest: false })
    expect(calls).toEqual([{ method: 'GET', path: GOAL_API_PATHS.plan }])
  })

  it('submits only answers and initial intent, then uses the returned numeric snapshot', async () => {
    const { repository, calls } = setup('goal-plan-answers-saved')
    const plan = await repository.goalPlan!.submitAnswers(answer)
    const dto = fixture<ServerOperationResponse<'submitMyGoalAnswers'>>('goal-plan-answers-saved')
    expect(plan.targets).toEqual(dto.goalPlan.targets)
    expect(plan.onboarding).toBe('completed')
    expect(calls[0]).toMatchObject({ method: 'POST', path: GOAL_API_PATHS.answers, body: { ...answer, intent: 'initial' }, headers: { 'Idempotency-Key': 'ctxa-goal-command-1' } })
    plan.targets!.words++
    expect(dto.goalPlan.targets!.words).not.toBe(plan.targets!.words)
  })

  it('preserves one command key on uncertain failure and does not publish an optimistic edit', async () => {
    const { repository, calls, transport } = setup('goal-plan-disabled')
    const request = transport.request
    let fail = true
    transport.request = async (input) => {
      if (fail) {
        fail = false
        calls.push(input)
        throw new HttpRequestError({ kind: 'network', message: 'offline' })
      }
      return request(input)
    }
    const learning = createLearningDataFacade({ repository })
    await expect(learning.updateGoalPlan(targets, false)).rejects.toThrow('offline')
    expect(learning.getSnapshot().goalPlan).toBeNull()
    const saved = await learning.updateGoalPlan(targets, false)
    expect(saved.goalPlan?.enabled).toBe(false)
    expect(calls[0]).toEqual(calls[1])
    expect(calls[0].body).toEqual({ targets, enabled: false })
  })

  it.each(['practice', 'adjustment', 'reenabled'])('maps %s achievement independently from current satisfaction', async (reason) => {
    const { repository } = setup(`goal-plan-achieved-${reason}`)
    const plan = await repository.goalPlan!.heartbeat({ sessionId: 'session', action: 'start' }, 'test-key-1').then(result => result.plan)
    expect(plan.achievement?.reason).toBe(reason)
    expect(plan.achievedByRequest).toBe(reason === 'practice')
    const raised = { ...plan, satisfied: false, targets: { questions: 100, minutes: 1440, words: 1000 } }
    expect(goalPlanStatus(raised)).toBe('今日已达成 · 当前目标已调整')
  })

  it('does not expose personal goals to an unauthenticated repository and validates exact target bounds', () => {
    const repository = createRemoteLearningRepository(undefined, { authenticated: false })
    expect(repository.goalPlan).toBeUndefined()
    expect(validGoalTargets({ questions: 100, minutes: 1440, words: 1000 })).toBe(true)
    for (const field of ['questions', 'minutes', 'words'] as const) {
      const upper = { questions: 100, minutes: 1440, words: 1000 }
      upper[field]++
      expect(validGoalTargets(upper)).toBe(false)
    }
  })
})

it('sends only the heartbeat body and clears only the current account legacy queue', async () => {
  const values = new Map<string, unknown>([['ctxa.practice-intervals.v1.a', [{ old: true }]], ['ctxa.practice-intervals.v1.b', [{ old: true }]]])
  const storage = { getStorageSync: (key: string) => values.get(key), setStorageSync: (key: string, value: unknown) => values.set(key, value) }
  const calls: LearningRemoteRequest[] = []
  const transport: LearningRemoteTransport = { request: async <T>(input: LearningRemoteRequest) => {
    calls.push(input)
    return fixture<T>('goal-plan-achieved-practice')
  } }
  const port = createRemoteGoalPlan(transport, () => 'id', { accountId: 'a', storage })
  expect(values.get('ctxa.practice-intervals.v1.a')).toEqual([])
  expect(values.get('ctxa.practice-intervals.v1.b')).toEqual([{ old: true }])
  const result = await port.heartbeat({ action: 'start', sessionId: 'session' }, 'presence-key')
  expect(calls[0]).toEqual({ method: 'POST', path: '/api/v1/me/practice-heartbeats', body: { action: 'start', sessionId: 'session' }, headers: { 'Idempotency-Key': 'presence-key' } })
  expect(result.plan.achievedByRequest).toBe(true)
})
