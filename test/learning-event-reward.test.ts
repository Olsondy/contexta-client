import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import {
  createFixtureLearningRepository,
  createLearningDataFacade,
  createRemoteLearningRepository,
  LEARNING_API_PATHS,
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

type EventResponse = ServerOperationResponse<'appendTrainingEvent'>
type Reward = EventResponse['reward']

const catalog = fixtureBody<ServerOperationResponse<'listPublicWordbooks'>>('public-wordbook-catalog')
const releaseItem = fixtureBody<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
const sessionResponse = fixtureBody<ServerOperationResponse<'getTrainingSession'>>('authenticated-training-session')
const overview = fixtureBody<ServerOperationResponse<'getMyRewards'>>('rewards-before-goal-or-grants')
const wordbook = catalog.items[0]
const [choiceQuestion] = sessionResponse.session.questions
const selectedOptionId = choiceQuestion.questionType === 'single-choice.v1' ? choiceQuestion.options[1].optionId : ''

it('continues cycling after every question has been deferred without completing or granting rewards', async () => {
  const session = structuredClone(sessionResponse.session)
  const submitted: string[] = []
  const harness = createHarness((request) => {
    const body = request.body as { questionId: string, type: string }
    expect(body.type).toBe('skip')
    submitted.push(body.questionId)
    session.questions = session.questions.map(question => question.questionId === body.questionId
      ? { ...question, deferredAt: '2026-10-31T00:00:00.000Z' }
      : question)
    session.version++
    return eventResponse({ acceptedEvent: 'skip', completed: false, session: structuredClone(session), reward: reward({ eventXpGranted: 0 }) })
  })
  await harness.start()
  const count = session.questions.length
  expect(count).toBeGreaterThan(1)
  for (let turn = 0; turn < count * 3; turn++) {
    const next = await harness.learning.advanceSession()
    expect(next.questionNumber).toBe((turn + 1) % count + 1)
    expect(next).toMatchObject({ completed: false, needsReview: false, answer: null, answeredQuestionCount: 0 })
    expect(next.questions?.every(question => question.state === 'pending' && !question.needsReview)).toBe(true)
  }
  expect(submitted).toEqual(Array.from({ length: count * 3 }, (_, index) => session.questions[index % count].questionId))
  expect(harness.growthReads()).toBe(0)
})

function reward(overrides: Partial<Reward> = {}): Reward {
  return {
    badgesGranted: [],
    completionPointsGranted: 0,
    daily: { ...overview.daily, handledQuestionCount: 1 },
    eventXpGranted: 2,
    goalReachedByEvent: false,
    pointsBalance: 5,
    sessionXpGranted: 2,
    xpTotal: 130,
    level: { ...overview.level },
    sessionLevelUp: null,
    ...overrides,
  }
}

function eventResponse(overrides: Partial<EventResponse> = {}): EventResponse {
  const answered = {
    ...sessionResponse.session,
    version: sessionResponse.session.version + 1,
    handledQuestionCount: 1,
    questions: sessionResponse.session.questions.map((question, index) => index === 0
      ? { ...question, state: 'answeredCorrect' as const, correct: true, handledAt: '2026-09-13T00:01:00.000Z', selectedAnswer: { selectedOptionId } }
      : question),
  }
  return {
    acceptedEvent: 'answer',
    completed: false,
    idempotent: false,
    requestId: 'request-event',
    reward: reward(),
    session: answered,
    ...overrides,
  } as EventResponse
}

function createHarness(onEvent: (request: LearningRemoteRequest) => Promise<unknown> | unknown, options: { learningStateFail?: () => boolean, rewardsFail?: boolean, growthResponse?: () => unknown | Promise<unknown>, defaultIds?: boolean, currentSession?: () => ServerOperationResponse<'getTrainingSession'>, initialSession?: ServerOperationResponse<'getTrainingSession'> } = {}) {
  const requests: LearningRemoteRequest[] = []
  let growthReads = 0
  const repository = createRemoteLearningRepository({
    request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
      requests.push(request)
      if (request.path === LEARNING_API_PATHS.personalWordbooks) {
        return {
          activeWordbookId: wordbook.wordbookId,
          items: [{ ...wordbook, learning: { completedWordCount: 0, hasLearningHistory: true, lastLearnedAt: null } }],
          requestId: 'request-wordbooks',
        } as Response
      }
      if (request.path === LEARNING_API_PATHS.learningState) {
        if (options.learningStateFail?.())
          throw new HttpRequestError({ kind: 'network', message: 'offline' })
        return { currentWordbook: null, lastLearnedAt: null, requestId: 'request-state', resumableSessions: [], wordbooks: [] } as Response
      }
      if (request.path === LEARNING_API_PATHS.releaseItems(wordbook.wordbookId)) {
        return {
          clientSchemaVersion: 'client-content.v1',
          items: [{
            learningPriority: releaseItem.learningPriority,
            position: releaseItem.position,
            pronunciation: releaseItem.pronunciation,
            questionCount: releaseItem.questions.length,
            releaseItemId: releaseItem.releaseItemId,
            senses: releaseItem.senses,
            word: releaseItem.word,
            wordId: releaseItem.wordId,
          }],
          nextCursor: null,
          releaseId: releaseItem.releaseId,
          requestId: 'request-items',
          totalWordCount: 1,
          wordbookId: wordbook.wordbookId,
        } as Response
      }
      if (request.path === LEARNING_API_PATHS.releaseItem(releaseItem.releaseItemId))
        return releaseItem as Response
      if (request.path === LEARNING_API_PATHS.wordLearningState(wordbook.wordbookId, releaseItem.releaseId, releaseItem.releaseItemId)) {
        return {
          completed: false,
          contentUpdated: false,
          inProgressSession: null,
          needsReviewCount: 0,
          nextPurpose: 'practice',
          releaseId: releaseItem.releaseId,
          releaseItemId: releaseItem.releaseItemId,
          requestId: 'request-word-state',
          wordbookId: wordbook.wordbookId,
          wordId: releaseItem.wordId,
        } as Response
      }
      if (request.path === LEARNING_API_PATHS.sessions)
        return (options.initialSession ?? sessionResponse) as Response
      if (request.path === LEARNING_API_PATHS.events(sessionResponse.session.sessionId))
        return await onEvent(request) as Response
      if (request.path === LEARNING_API_PATHS.session(sessionResponse.session.sessionId))
        return (options.currentSession?.() ?? { ...sessionResponse, session: eventResponse().session }) as Response
      if (request.path === LEARNING_API_PATHS.rewards) {
        growthReads++
        if (options.rewardsFail)
          throw new HttpRequestError({ kind: 'network', message: 'offline' })
        if (options.growthResponse)
          return await options.growthResponse() as Response
        return { ...overview, xpTotal: 140, pointsBalance: 6 } as Response
      }
      throw new Error(`unexpected request: ${request.method} ${request.path}`)
    },
  }, options.defaultIds ? {} : { createId: () => 'idempotency-key' })
  const learning = createLearningDataFacade({ repository })
  return {
    learning,
    requests,
    growthReads: () => growthReads,
    async start() {
      await learning.loadLearning(wordbook.wordbookId)
      await learning.startSession({ wordbookId: wordbook.wordbookId, word: releaseItem.word })
    },
  }
}

describe('confirmed training event rewards', () => {
  it('resumes a review subset using its own positions and restores a handled answer on conflict', async () => {
    const initial = structuredClone(sessionResponse)
    const judgment = initial.session.questions.find(question => question.questionType === 'true-false.v1')!
    if (judgment.questionType !== 'true-false.v1')
      throw new Error('A judgment question is required')
    initial.session.purpose = 'review'
    initial.session.questionCount = 1
    initial.session.questions = [{ ...judgment, position: 3 }]
    const confirmed = structuredClone(initial)
    confirmed.session.questions[0] = { ...judgment, position: 3, state: 'answeredIncorrect', selectedAnswer: { value: false }, correct: false, needsReview: true }
    confirmed.session.version++
    confirmed.session.handledQuestionCount = 1
    const harness = createHarness((request) => {
      expect(request.body).toMatchObject({ questionId: judgment.questionId, answer: { kind: 'trueFalse', value: true } })
      throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'QUESTION_ALREADY_ANSWERED', message: 'already answered' })
    }, { initialSession: initial, currentSession: () => confirmed })
    await harness.start()
    expect(harness.learning.getSnapshot().session).toMatchObject({ purpose: 'review', questionNumber: 1, questionTotal: 1, questions: [{ position: 1, questionId: judgment.questionId, state: 'pending' }] })
    const outcome = await harness.learning.answerSession({ value: true })
    expect(outcome.session).toMatchObject({ questionNumber: 1, questions: [{ position: 1, state: 'answeredIncorrect' }], answer: { choiceId: 'false', correct: false } })
    expect(outcome.reward).toBeNull()
  })
  it.each(['answer', 'reveal'] as const)('keeps accepted %s feedback when the subsequent progress read fails', async (action) => {
    let failProgress = false
    const harness = createHarness(() => {
      failProgress = true
      return eventResponse({ acceptedEvent: action })
    }, { learningStateFail: () => failProgress })
    await harness.start()

    const outcome = action === 'answer'
      ? await harness.learning.answerSession({ choiceId: selectedOptionId })
      : await harness.learning.revealSessionAnswer()

    expect(outcome.session.questions?.[0].state).toBe('answeredCorrect')
    expect(outcome.session.answer).not.toBeNull()
    expect(outcome.reward?.eventXpGranted).toBe(2)
    expect(harness.learning.getSnapshot().session).toEqual(outcome.session)
  })

  it('does not carry an old award refresh over an account change while waiting for an earlier read', async () => {
    let releaseOverview!: (value: unknown) => void
    const earlierResponse = new Promise(resolve => releaseOverview = resolve)
    const harness = createHarness(() => eventResponse({ reward: reward({ badgesGranted: ['firstReviewSession'] }) }), { growthResponse: () => earlierResponse })
    await harness.start()
    const earlierRead = harness.learning.loadGrowth()
    // Attach before releasing, so the expected stale-account rejection is handled.
    const rejected = expect(earlierRead).rejects.toThrow('账户已切换')
    await harness.learning.answerSession({ choiceId: selectedOptionId })
    await harness.learning.replaceRepository(createFixtureLearningRepository(), { refresh: false })
    releaseOverview(overview)
    await rejected
    await Promise.resolve()
    expect(harness.growthReads()).toBe(1)
    expect(harness.learning.getSnapshot().growth).toBeNull()
  })

  it('refreshes confirmed medal dates after an accepted mid-session award', async () => {
    const harness = createHarness(() => eventResponse({ reward: reward({ badgesGranted: ['firstReviewSession'] }) }))
    await harness.start()
    const before = harness.growthReads()
    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })
    await harness.learning.loadGrowth()
    expect(outcome.session.completed).toBe(false)
    expect(outcome.reward?.badgesGranted).toEqual(['firstReviewSession'])
    expect(harness.growthReads()).toBe(before + 1)
    expect(harness.learning.getSnapshot().growthReady).toBe(true)
  })

  it('does not refresh or celebrate a replayed mid-session medal award', async () => {
    const harness = createHarness(() => eventResponse({ idempotent: true, reward: reward({ badgesGranted: ['firstReviewSession'] }) }))
    await harness.start()
    const before = harness.growthReads()
    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })
    expect(outcome.reward).toMatchObject({ badgesGranted: ['firstReviewSession'], replayed: true })
    expect(harness.growthReads()).toBe(before)
  })

  it('keeps an accepted mid-session award when its overview refresh fails', async () => {
    const harness = createHarness(() => eventResponse({ reward: reward({ badgesGranted: ['firstReviewSession'] }) }), { rewardsFail: true })
    await harness.start()
    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })
    expect(outcome.reward?.badgesGranted).toEqual(['firstReviewSession'])
    await expect(harness.learning.loadGrowth()).rejects.toBeInstanceOf(HttpRequestError)
    expect(outcome.session.answer).not.toBeNull()
  })

  it('retains an admin-created award identifier without losing the accepted answer', async () => {
    const harness = createHarness(() => ({
      ...eventResponse(),
      reward: { ...reward(), badgesGranted: ['firstReviewSession', 'futureMedal'] },
    }))
    await harness.start()
    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })
    expect(outcome.reward?.badgesGranted).toEqual(['firstReviewSession', 'futureMedal'])
    expect(outcome.session.answer).not.toBeNull()
  })

  it('returns the accepted event reward together with the updated session', async () => {
    const harness = createHarness(() => eventResponse())
    await harness.start()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.session.answer).toMatchObject({ correct: true })
    expect(outcome.reward).toEqual({
      eventXpGranted: 2,
      xpTotal: 130,
      pointsBalance: 5,
      goalReachedByEvent: false,
      daily: { ...overview.daily, handledQuestionCount: 1 },
      sessionXpGranted: 2,
      completionPointsGranted: 0,
      badgesGranted: [],
      replayed: false,
      level: { ...overview.level },
      sessionLevelUp: null,
    })
  })

  it('carries the level and a level-up crossed during the session', async () => {
    const levelUp = fixtureBody<EventResponse>('training-event-level-up')
    const harness = createHarness(() => eventResponse({ reward: reward({ level: levelUp.reward.level, sessionLevelUp: levelUp.reward.sessionLevelUp }) }))
    await harness.start()
    await harness.learning.loadGrowth()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toMatchObject({ level: { level: 2, levelStartXp: 20, nextLevelXp: 50 }, sessionLevelUp: { from: 1, to: 2 } })
    expect(harness.learning.getSnapshot().growth?.level).toEqual({ level: 2, levelStartXp: 20, nextLevelXp: 50 })
  })

  it('keeps the last known level when a reward reports none', async () => {
    const harness = createHarness(() => eventResponse({ reward: { ...reward(), level: undefined as never, sessionLevelUp: undefined as never } }))
    await harness.start()
    await harness.learning.loadGrowth()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toMatchObject({ level: null, sessionLevelUp: null })
    expect(harness.learning.getSnapshot().growth?.level).toEqual(overview.level)
  })

  it('carries the session totals, first-completion points and badges of the completing event', async () => {
    const harness = createHarness(() => eventResponse({
      completed: true,
      session: { ...eventResponse().session, status: 'completed' },
      reward: reward({ sessionXpGranted: 14, completionPointsGranted: 3, badgesGranted: ['firstWordCompletion'] }),
    }))
    await harness.start()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.session.completed).toBe(true)
    expect(outcome.reward).toMatchObject({
      sessionXpGranted: 14,
      completionPointsGranted: 3,
      badgesGranted: ['firstWordCompletion'],
    })
  })

  it('re-reads the account overview once the session completes, for streak and badges', async () => {
    const harness = createHarness(() => eventResponse({
      completed: true,
      session: { ...eventResponse().session, status: 'completed' },
    }))
    await harness.start()
    const readsBefore = harness.growthReads()

    await harness.learning.answerSession({ choiceId: selectedOptionId })
    await harness.learning.loadGrowth() // joins the background re-read instead of starting another

    expect(harness.growthReads()).toBe(readsBefore + 1)
    expect(harness.learning.getSnapshot()).toMatchObject({ growthReady: true, growth: { xpTotal: 140 } })
  })

  it('re-reads after completion even when an older overview read is still in flight', async () => {
    const harness = createHarness(() => eventResponse({
      completed: true,
      session: { ...eventResponse().session, status: 'completed' },
    }))
    await harness.start()
    const readsBefore = harness.growthReads()
    const earlier = harness.learning.loadGrowth()

    await harness.learning.answerSession({ choiceId: selectedOptionId })
    await earlier
    await vi.waitFor(() => expect(harness.growthReads()).toBe(readsBefore + 2))
  })

  it('keeps the completing answer when the overview re-read fails', async () => {
    const harness = createHarness(() => eventResponse({
      completed: true,
      session: { ...eventResponse().session, status: 'completed' },
    }), { rewardsFail: true })
    await harness.start()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.session.completed).toBe(true)
    expect(outcome.reward).toMatchObject({ sessionXpGranted: 2 })
    await expect(harness.learning.loadGrowth()).rejects.toBeInstanceOf(HttpRequestError)
    expect(harness.learning.getSnapshot().growthReady).toBe(false)
  })

  it('keeps a zero grant as a neutral confirmed reward', async () => {
    const harness = createHarness(() => eventResponse({ reward: reward({ eventXpGranted: 0, xpTotal: 128 }) }))
    await harness.start()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toMatchObject({ eventXpGranted: 0, xpTotal: 128, replayed: false })
  })

  it('marks an idempotent replay so the page never celebrates it twice', async () => {
    const harness = createHarness(() => eventResponse({ idempotent: true }))
    await harness.start()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toMatchObject({ eventXpGranted: 2, replayed: true })
  })

  it('returns the reward for a reveal, which the Server also counts', async () => {
    const harness = createHarness(() => eventResponse({ acceptedEvent: 'reveal', reward: reward({ eventXpGranted: 1, xpTotal: 129 }) }))
    await harness.start()

    const outcome = await harness.learning.revealSessionAnswer()

    expect(outcome.reward).toMatchObject({ eventXpGranted: 1, xpTotal: 129 })
  })

  it.each(['SESSION_VERSION_CONFLICT', 'QUESTION_ALREADY_ANSWERED'])('invents no reward after %s recovery and re-reads the account totals', async (code) => {
    const harness = createHarness(() => {
      throw new HttpRequestError({ kind: 'server', statusCode: 409, code, message: 'conflict' })
    })
    await harness.start()
    await harness.learning.loadGrowth()
    const readsBefore = harness.growthReads()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toBeNull()
    expect(outcome.session.questions?.[0].state).toBe('answeredCorrect')
    expect(harness.growthReads()).toBe(readsBefore + 1)
    expect(harness.learning.getSnapshot().growth).toMatchObject({ xpTotal: 140, pointsBalance: 6 })
  })

  it.each(['answer', 'reveal'] as const)('restores an already handled judgment question after %s conflict without resubmitting or granting', async (action) => {
    const confirmed = structuredClone(sessionResponse)
    const judgment = confirmed.session.questions.find(question => question.questionType === 'true-false.v1')!
    judgment.state = 'answeredIncorrect'
    judgment.selectedAnswer = { value: false }
    judgment.correct = false
    judgment.needsReview = true
    confirmed.session.version++
    confirmed.session.handledQuestionCount = 1
    confirmed.session.needsReviewCount = 1
    const harness = createHarness(() => {
      throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'QUESTION_ALREADY_ANSWERED', message: 'already answered' })
    }, { currentSession: () => confirmed })
    await harness.start()
    harness.learning.viewSessionQuestion(judgment.position)
    const outcome = action === 'answer'
      ? await harness.learning.answerSession({ value: true })
      : await harness.learning.revealSessionAnswer()
    expect(outcome.reward).toBeNull()
    expect(outcome.session).toMatchObject({ questionNumber: judgment.position, version: confirmed.session.version, answer: { mode: 'choice', choiceId: 'false', correct: false }, completed: false })
    expect(outcome.session.questions?.find(question => question.questionId === judgment.questionId)?.state).toBe('answeredIncorrect')
    expect(harness.requests.filter(request => request.path === LEARNING_API_PATHS.events(confirmed.session.sessionId))).toHaveLength(1)
    expect(harness.requests.filter(request => request.path === LEARNING_API_PATHS.session(confirmed.session.sessionId))).toHaveLength(1)
    const repeated = await harness.learning.answerSession({ value: true })
    const revealed = await harness.learning.revealSessionAnswer()
    expect(repeated.reward).toBeNull()
    expect(revealed.reward).toBeNull()
    expect(repeated.session.answer).toEqual(outcome.session.answer)
    expect(revealed.session.answer).toEqual(outcome.session.answer)
    expect(harness.requests.filter(request => request.path === LEARNING_API_PATHS.events(confirmed.session.sessionId))).toHaveLength(1)
  })

  it('updates the confirmed account totals from the accepted reward', async () => {
    const harness = createHarness(() => eventResponse({
      reward: reward({ xpTotal: 131, pointsBalance: 7, daily: { ...overview.daily, handledQuestionCount: 3 } }),
    }))
    await harness.start()
    await harness.learning.loadGrowth()

    await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(harness.learning.getSnapshot().growth).toMatchObject({
      xpTotal: 131,
      pointsBalance: 7,
      daily: { handledQuestionCount: 3 },
    })
  })

  it('carries the threshold crossing and the reached daily state into the account totals', async () => {
    const reached = { ...overview.daily, goalQuestionCount: 3, handledQuestionCount: 3, goalReached: true }
    const harness = createHarness(() => eventResponse({ reward: reward({ goalReachedByEvent: true, daily: reached }) }))
    await harness.start()
    await harness.learning.loadGrowth()

    const outcome = await harness.learning.answerSession({ choiceId: selectedOptionId })

    expect(outcome.reward).toMatchObject({ goalReachedByEvent: true, replayed: false })
    expect(harness.learning.getSnapshot().growth?.daily).toEqual(reached)
  })

  it('propagates a failed event without a reward and keeps the last confirmed totals', async () => {
    const harness = createHarness(() => {
      throw new HttpRequestError({ kind: 'network', message: 'offline' })
    })
    await harness.start()
    await harness.learning.loadGrowth()

    await expect(harness.learning.answerSession({ choiceId: selectedOptionId })).rejects.toBeInstanceOf(HttpRequestError)
    expect(harness.learning.getSnapshot().growth).toMatchObject({ xpTotal: 140 })
  })

  it('reports no reward from the fixture repository, which has no reward engine', async () => {
    const learning = createLearningDataFacade({
      repository: createFixtureLearningRepository({ activeWordbookId: 'toefl', now: () => new Date(2026, 7, 11, 12) }),
    })
    await learning.bootstrap()
    await learning.startSession({ wordbookId: 'toefl', word: 'prized' })

    const outcome = await learning.answerSession({ choiceId: 'valued' })

    expect(outcome.reward).toBeNull()
    expect(outcome.session.answer).toMatchObject({ choiceId: 'valued', correct: true })
  })
})

describe('independent three-part event projection', () => {
  it.each([false, true])('uses the new goal fact without changing legacy rewards (replayed=%s)', async (replayed) => {
    const goal = fixtureBody<ServerOperationResponse<'reportMyPracticeHeartbeat'>>('goal-plan-achieved-practice').goalPlan
    const harness = createHarness(() => eventResponse({ idempotent: replayed, reward: reward({ goalPlan: goal, goalPlanAchievedByEvent: true, goalReachedByEvent: false }) }))
    await harness.start()
    const result = await harness.learning.answerSession({ choiceId: selectedOptionId })
    expect(result.reward?.goalReachedByEvent).toBe(false)
    expect(result.reward?.goalPlan?.achievedByRequest).toBe(!replayed)
    expect(harness.learning.getSnapshot().goalPlan).toMatchObject({ mode: 'threePart', achievement: goal.achievement, progress: goal.progress })
  })
})

it('sends a UUID event identifier compatible with the learning service validator', async () => {
  const harness = createHarness(() => eventResponse(), { defaultIds: true })
  await harness.start()
  await harness.learning.answerSession({ choiceId: selectedOptionId })
  const event = harness.requests.find(request => request.path === LEARNING_API_PATHS.events(sessionResponse.session.sessionId))
  expect(event?.body).toMatchObject({ clientEventId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/) })
})

describe('continue-only session reads', () => {
  it('reads the original session without creating a new round or submitting an event', async () => {
    const harness = createHarness(() => {
      throw new Error('Unexpected event')
    }, { currentSession: () => sessionResponse })
    await harness.learning.loadLearning(wordbook.wordbookId)
    const session = await harness.learning.startSession({
      wordbookId: wordbook.wordbookId,
      word: releaseItem.word,
      resumeOnly: true,
      resumeSessionId: sessionResponse.session.sessionId,
    })
    expect(session.sessionId).toBe(sessionResponse.session.sessionId)
    expect(harness.requests.filter(request => request.method === 'POST')).toEqual([])
    expect(harness.requests.some(request => request.path === LEARNING_API_PATHS.session(session.sessionId!))).toBe(true)
  })

  it('does not create a session when the advertised continuation has disappeared', async () => {
    const harness = createHarness(() => null)
    await harness.learning.loadLearning(wordbook.wordbookId)
    await expect(harness.learning.startSession({ wordbookId: wordbook.wordbookId, word: releaseItem.word, resumeOnly: true }))
      .rejects
      .toMatchObject({ code: 'SESSION_NOT_FOUND' })
    expect(harness.requests.some(request => request.method === 'POST')).toBe(false)
  })

  it('rejects a stale content identity instead of restoring a cursor into another release', async () => {
    const changed = structuredClone(sessionResponse)
    changed.session.releaseId = 'other-release'
    const harness = createHarness(() => null, { currentSession: () => changed })
    await harness.learning.loadLearning(wordbook.wordbookId)
    await expect(harness.learning.startSession({ wordbookId: wordbook.wordbookId, word: releaseItem.word, resumeOnly: true, resumeSessionId: changed.session.sessionId }))
      .rejects
      .toMatchObject({ code: 'CONTENT_UPDATED' })
  })
})
