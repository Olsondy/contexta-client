import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createLearningDataFacade,
  createRemoteLearningRepository,
  LEARNING_API_PATHS,
  mapRemoteTodaySummary,
  mapRemoteWordbook,
} from '../src/data/learning'

function fixtureBody<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: Array<{ name: string, body: unknown }> }
  const fixture = fixtures.find(item => item.name === name)
  if (!fixture)
    throw new Error(`required Server fixture is missing: ${name}`)
  return fixture.body as Response
}

describe('current contract today summary and learning totals', () => {
  it('maps the day across two wordbooks without summing anything', () => {
    const today = mapRemoteTodaySummary(fixtureBody<ServerOperationResponse<'getMyToday'>>('today-across-two-wordbooks'))

    expect(today).toMatchObject({ date: '2026-09-13', handledQuestionCount: 12, xpGranted: 46, pointsGranted: 3 })
    expect(today.wordbooks.map(item => [item.name, item.handledQuestionCount, item.completedWordCount, item.xpGranted, item.pointsGranted])).toEqual([
      ['学术阅读词汇', 0, 1, 0, 1],
      ['核心词汇', 12, 1, 46, 2],
    ])
  })

  it('maps an empty day to zeros and no wordbooks', () => {
    const today = mapRemoteTodaySummary(fixtureBody<ServerOperationResponse<'getMyToday'>>('today-without-practice'))

    expect(today).toMatchObject({ handledQuestionCount: 0, xpGranted: 0, pointsGranted: 0, wordbooks: [] })
  })

  it('carries each wordbook\'s start and total handled questions', () => {
    const list = fixtureBody<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
    const [started, untouched] = list.items.map(mapRemoteWordbook)

    expect(started).toMatchObject({ firstLearnedAt: '2026-09-01T11:05:00.000Z', totalHandledQuestionCount: 58 })
    expect(untouched).toMatchObject({ firstLearnedAt: null, totalHandledQuestionCount: 0, hasLearningRecord: false })
  })

  it('reads the summary, the completed wordbook count and the learned word count through the facade', async () => {
    const list = fixtureBody<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
    const rewards = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
        if (request.path === LEARNING_API_PATHS.today)
          return fixtureBody<Response>('today-across-two-wordbooks')
        if (request.path === LEARNING_API_PATHS.personalWordbooks)
          return list as Response
        if (request.path === LEARNING_API_PATHS.rewards)
          return { ...rewards, learnedWordCount: 44 } as Response
        throw new Error(`unexpected request: ${request.path}`)
      },
    })
    const learning = createLearningDataFacade({ repository })

    expect((await learning.getTodaySummary())?.wordbooks).toHaveLength(2)
    expect(await learning.getCompletedWordbookCount()).toBe(list.completedWordbookCount)
    expect((await learning.loadGrowth()).growth?.learnedWordCount).toBe(44)
  })
})
