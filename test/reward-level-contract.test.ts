import type { ServerOperationResponse } from '../src/api/generated/server-api'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createFixtureLearningRepository,
  createRemoteLearningRepository,
  LEARNING_API_PATHS,
  mapAccountLevel,
  mapRemoteStatistics,
  mapRemoteTrainingSession,
  mapSessionLevelUp,
  mapXpPreview,
} from '../src/data/learning'

function fixtureBody<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as {
    fixtures: Array<{ name: string, body: unknown }>
  }
  const fixture = fixtures.find(item => item.name === name)
  if (!fixture)
    throw new Error(`required Server fixture is missing: ${name}`)
  return fixture.body as Response
}

type SessionResponse = ServerOperationResponse<'getTrainingSession'>

describe('client API 11.1 contract lock', () => {
  it('locks the release with rewards, levels and wordbook learning purposes', () => {
    const source = JSON.parse(readFileSync('contracts/server/source.json', 'utf8')) as { clientApiVersion: string }
    expect(source.clientApiVersion).toBe('12.10.0')
  })
})

describe('per-question XP preview', () => {
  it('maps the preview of every session question', () => {
    const response = fixtureBody<SessionResponse>('authenticated-training-session')
    const session = mapRemoteTrainingSession(response.session, 'word')

    expect(session.questions?.map(question => question.xpPreview))
      .toEqual(response.session.questions.map(question => question.xpPreview))
  })

  it('keeps a question already counted today at zero', () => {
    const response = fixtureBody<SessionResponse>('training-xp-claimed-today')
    const session = mapRemoteTrainingSession(response.session, 'word')

    expect(session.questions?.every(question => question.xpPreview?.claimedToday && question.xpPreview.base === 0)).toBe(true)
  })

  it('treats a missing or malformed preview as unknown', () => {
    expect(mapXpPreview(undefined)).toBeNull()
    expect(mapXpPreview({ base: 1, correctBonus: -1, claimedToday: false })).toBeNull()
    expect(mapXpPreview({ base: 1, correctBonus: 5 })).toBeNull()
  })
})

describe('account level', () => {
  it('maps a middle and the highest configured level', () => {
    const middle = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-middle-level')
    const maximum = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-maximum-level')

    expect(mapAccountLevel(middle.level)).toEqual(middle.level)
    expect(mapAccountLevel(maximum.level)).toEqual({ level: 30, levelStartXp: 20640, nextLevelXp: null })
  })

  it('treats a missing or malformed level as unknown', () => {
    expect(mapAccountLevel(undefined)).toBeNull()
    expect(mapAccountLevel({ level: 0, levelStartXp: 0, nextLevelXp: null })).toBeNull()
    expect(mapAccountLevel({ level: 2, levelStartXp: '20', nextLevelXp: 50 })).toBeNull()
  })

  it('reads the level with the account overview', async () => {
    const middle = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-middle-level')
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: { path: string }) => {
        if (request.path !== LEARNING_API_PATHS.rewards)
          throw new Error(`unexpected request ${request.path}`)
        return middle as Response
      },
    })

    expect((await repository.getGrowthSummary?.())?.level).toEqual(middle.level)
  })

  it('reports a level-up only when the session crossed one', () => {
    const levelUp = fixtureBody<ServerOperationResponse<'appendTrainingEvent'>>('training-event-level-up')
    const none = fixtureBody<ServerOperationResponse<'appendTrainingEvent'>>('training-event-without-level-up')

    expect(mapSessionLevelUp(levelUp.reward.sessionLevelUp)).toEqual({ from: 1, to: 2 })
    expect(mapSessionLevelUp(none.reward.sessionLevelUp)).toBeNull()
    expect(mapSessionLevelUp({ from: 3, to: 3 })).toBeNull()
  })
})

describe('seven-day questions and goals', () => {
  it('maps the handled questions and goal state of every day, keeping days without a goal as null', () => {
    const statistics = fixtureBody<ServerOperationResponse<'getMyStatistics'>>('account-wide-seven-day-statistics')
    const summary = mapRemoteStatistics(statistics)

    expect(summary.handledQuestionCount).toBe(statistics.totalHandledQuestionCount)
    expect(summary.goalReachedDayCount).toBe(statistics.goalReachedDayCount)
    expect(summary.days.map(day => [day.handledQuestionCount, day.goalReached]))
      .toEqual(statistics.days.map(day => [day.handledQuestionCount, day.goalReached]))
    expect(summary.days.some(day => day.goalReached === null)).toBe(true)
  })

  it('reads a lowered goal for today as reached', () => {
    const statistics = fixtureBody<ServerOperationResponse<'getMyStatistics'>>('seven-day-statistics-after-lowering-todays-goal')
    const today = mapRemoteStatistics(statistics).days.at(-1)

    expect(today?.goalReached).toBe(statistics.days.at(-1)?.goalReached)
  })
})

describe('fixture repository', () => {
  it('reports the structural level start and zero previews, like a Server without reward settings', async () => {
    const repository = createFixtureLearningRepository()
    const growth = await repository.getGrowthSummary?.()

    expect(growth?.level).toEqual({ level: 1, levelStartXp: 0, nextLevelXp: null })
  })
})
