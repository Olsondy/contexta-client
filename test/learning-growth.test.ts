import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createFixtureLearningRepository,
  createLearningDataFacade,
  createRemoteLearningRepository,
  LEARNING_API_PATHS,
} from '../src/data/learning'

interface ContractFixture {
  name: string
  body: unknown
}

function fixtureBody<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: ContractFixture[] }
  const fixture = fixtures.find(item => item.name === name)
  if (!fixture)
    throw new Error(`required Server fixture is missing: ${name}`)
  return fixture.body as Response
}

describe('account learning growth', () => {
  it('maps the complete configurable catalog without a seven-medal whitelist', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    const custom = { ...overview.badgeAssets[0], badgeId: 'custom-medal_1', name: '积少成多', description: '管理员设置的说明', material: 'gold' as const }
    const repository = createRemoteLearningRepository({
      request: async <Response>(): Promise<Response> => ({
        ...overview,
        daily: { ...overview.daily, timezone: 'UTC' },
        badgeAssets: [...overview.badgeAssets, custom],
        badges: [
          { badgeId: 'accountWelcome', grantedAt: '2025-03-01T03:00:00Z' },
          { badgeId: custom.badgeId, grantedAt: '2026-10-14T03:00:00Z' },
        ],
      }) as Response,
    })
    const learning = createLearningDataFacade({ repository })
    const growth = (await learning.loadGrowth()).growth!
    expect(growth.badgeCatalog).toHaveLength(overview.badgeAssets.length + 1)
    expect(growth.badgeCatalog.at(-1)).toMatchObject({ id: custom.badgeId, name: custom.name, description: custom.description, material: 'gold', colorUrl: custom.colorUrl, grayscaleUrl: custom.grayscaleUrl })
    expect(growth.badges).toEqual([
      { badgeId: 'accountWelcome', grantedAt: '2025-03-01T03:00:00Z' },
      { badgeId: custom.badgeId, grantedAt: '2026-10-14T03:00:00Z' },
    ])
    expect(growth.daily.timezone).toBe('UTC')
    growth.badgeCatalog[0].name = 'mutated snapshot'
    expect(learning.getSnapshot().growth?.badgeCatalog[0].name).toBe(overview.badgeAssets[0].name)
  })

  it('isolates malformed catalog entries while keeping totals and valid entries', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    const repository = createRemoteLearningRepository({
      request: async <Response>() => ({
        ...overview,
        badgeAssets: [
          ...overview.badgeAssets,
          overview.badgeAssets[0],
          null,
          { ...overview.badgeAssets[0], badgeId: 'bad-url', colorUrl: 'file:///tmp/art.png' },
          { ...overview.badgeAssets[0], badgeId: 'bad-material', material: 'bronze' },
          { ...overview.badgeAssets[0], badgeId: 'bad-name', name: '' },
          { ...overview.badgeAssets[0], badgeId: 'bad-version', version: 'invalid' },
        ],
      }) as Response,
    })
    const growth = await repository.getGrowthSummary()
    expect(growth.badgeCatalog).toHaveLength(overview.badgeAssets.length)
    expect(growth.xpTotal).toBe(overview.xpTotal)
    expect(growth.badgeCatalog.find(badge => badge.id === 'firstWordbookCompletion')).toMatchObject({ material: 'gold' })
  })

  it('reads the Server account summary and immediately uses its recalculated daily goal', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    const savedGoal = fixtureBody<ServerOperationResponse<'setMyDailyGoal'>>('daily-goal-with-existing-progress')
    const requests: LearningRemoteRequest[] = []
    let commandId = 0
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
        requests.push(request)
        if (request.path === LEARNING_API_PATHS.rewards) {
          return {
            ...overview,
            xpTotal: 87,
            pointsBalance: 5,
            practiceDays: { currentStreak: 3, longestStreak: 7, totalDays: 9, lastCompletedDate: '2026-09-12' },
            badges: [{ badgeId: 'firstWordCompletion', grantedAt: '2026-09-12T08:00:00.000Z' }],
          } as Response
        }
        if (request.path === LEARNING_API_PATHS.dailyGoal) {
          const goalQuestionCount = (request.body as { goalQuestionCount: number }).goalQuestionCount
          return goalQuestionCount === 2
            ? savedGoal as Response
            : { ...savedGoal, daily: { ...savedGoal.daily, goalQuestionCount } } as Response
        }
        throw new Error(`unexpected request: ${request.path}`)
      },
    }, { createId: () => `goal-command-${++commandId}` })
    const learning = createLearningDataFacade({ repository })

    const initial = await learning.loadGrowth()
    expect(initial.growth).toMatchObject({
      xpTotal: 87,
      pointsBalance: 5,
      daily: { goalQuestionCount: null, handledQuestionCount: 0, goalReached: false },
      practiceDays: { currentStreak: 3, longestStreak: 7, totalDays: 9 },
      badges: [{ badgeId: 'firstWordCompletion' }],
    })
    const updated = await learning.setDailyGoal(2)
    expect(updated.growth).toMatchObject({
      xpTotal: 87,
      pointsBalance: 5,
      daily: { goalQuestionCount: 2, handledQuestionCount: 2, goalReached: true },
    })
    expect((await learning.setDailyGoal(1)).growth?.daily).toMatchObject({
      goalQuestionCount: 1,
      handledQuestionCount: 2,
      goalReached: true,
    })
    expect(requests).toEqual([
      { method: 'GET', path: LEARNING_API_PATHS.rewards },
      {
        method: 'PUT',
        path: LEARNING_API_PATHS.dailyGoal,
        headers: { 'Idempotency-Key': 'goal-command-1' },
        body: { goalQuestionCount: 2 },
      },
      {
        method: 'PUT',
        path: LEARNING_API_PATHS.dailyGoal,
        headers: { 'Idempotency-Key': 'goal-command-2' },
        body: { goalQuestionCount: 1 },
      },
    ])
  })

  it('preserves the last confirmed goal when saving fails, then allows clearing it', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
        if (request.path === LEARNING_API_PATHS.rewards)
          return { ...overview, daily: { ...overview.daily, goalQuestionCount: 12, handledQuestionCount: 4 } } as Response
        if (request.path === LEARNING_API_PATHS.dailyGoal) {
          if ((request.body as { goalQuestionCount: number | null }).goalQuestionCount !== null)
            throw new Error('network unavailable')
          return { daily: { ...overview.daily, handledQuestionCount: 4 }, requestId: 'cleared' } as Response
        }
        throw new Error(`unexpected request: ${request.path}`)
      },
    })
    const learning = createLearningDataFacade({ repository })
    await learning.loadGrowth()

    await expect(learning.setDailyGoal(20)).rejects.toThrow('network unavailable')
    expect(learning.getSnapshot().growth?.daily.goalQuestionCount).toBe(12)
    expect((await learning.setDailyGoal(null)).growth?.daily).toMatchObject({
      goalQuestionCount: null,
      handledQuestionCount: 4,
      goalReached: false,
    })
  })

  it('discards a late summary after the Learner Account source changes', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    let releaseOld: ((value: ServerOperationResponse<'getMyRewards'>) => void) | undefined
    const oldSummary = new Promise<ServerOperationResponse<'getMyRewards'>>((resolve) => {
      releaseOld = resolve
    })
    const oldRepository = createRemoteLearningRepository({
      request: async <Response>() => oldSummary as Promise<Response>,
    })
    const learning = createLearningDataFacade({ repository: oldRepository })
    const pending = learning.loadGrowth()

    await learning.replaceRepository(createFixtureLearningRepository({
      now: () => new Date('2026-09-13T04:00:00.000Z'),
    }), { refresh: false })
    releaseOld?.({ ...overview, xpTotal: 999 })

    await expect(pending).rejects.toThrow('账户已切换')
    expect(learning.getSnapshot().growth).toBeNull()
    expect((await learning.loadGrowth()).growth?.xpTotal).toBe(0)
  })

  it('does not apply a completed goal command to another account', async () => {
    const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    let releaseGoal: ((value: ServerOperationResponse<'setMyDailyGoal'>) => void) | undefined
    const pendingGoal = new Promise<ServerOperationResponse<'setMyDailyGoal'>>((resolve) => {
      releaseGoal = resolve
    })
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
        if (request.path === LEARNING_API_PATHS.rewards)
          return overview as Response
        if (request.path === LEARNING_API_PATHS.dailyGoal)
          return pendingGoal as Promise<Response>
        throw new Error(`unexpected request: ${request.path}`)
      },
    })
    const learning = createLearningDataFacade({ repository })
    await learning.loadGrowth()
    const saving = learning.setDailyGoal(8)

    await learning.replaceRepository(createFixtureLearningRepository({
      now: () => new Date('2026-09-13T04:00:00.000Z'),
    }), { refresh: false })
    releaseGoal?.({
      daily: { ...overview.daily, goalQuestionCount: 8, goalReached: false },
      requestId: 'saved-for-old-account',
    })

    await expect(saving).rejects.toThrow('账户已切换')
    expect(learning.getSnapshot().growth).toBeNull()
  })
})
