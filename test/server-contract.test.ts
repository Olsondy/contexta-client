import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  createRemoteLearningRepository,
  LEARNING_API_PATHS,
  mapRemoteReleaseItem,
  mapRemoteWordbook,
  toRemoteEventBody,
} from '../src/data/learning'
import { mapRemoteTrainingSession } from '../src/data/learning/remote-dto'
import { getTrackLearningPriority } from '../src/domain/learning-content'
import { viewSessionQuestion } from '../src/domain/session-navigation'
import { projectSessionQuestion } from '../src/domain/session-presentation'

interface ContractFixture {
  name: string
  operationId: string
  body: unknown
}

function readFixtures(): ContractFixture[] {
  return (JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: ContractFixture[] }).fixtures
}

function fixtureBody<Response>(name: string): Response {
  const fixture = readFixtures().find(item => item.name === name)
  if (!fixture)
    throw new Error(`required Server fixture is missing: ${name}`)
  return fixture.body as Response
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

describe('locked Server client contract', () => {
  it('uses session-local positions when a review contains only later questions from the original word', () => {
    const dto = structuredClone(fixtureBody<ServerOperationResponse<'getTrainingSession'>>('authenticated-training-session').session)
    const original = dto.questions.find(question => question.questionType === 'true-false.v1')!
    dto.purpose = 'review'
    dto.questions = [{ ...original, position: 3, state: 'answeredIncorrect', selectedAnswer: { value: false }, correct: false }]
    dto.questionCount = 1
    dto.handledQuestionCount = 1
    const session = mapRemoteTrainingSession(dto, 'word', original.questionId)
    expect(session.questionNumber).toBe(1)
    expect(session.questions?.find(question => question.position === session.questionNumber)).toMatchObject({ questionId: original.questionId, state: 'answeredIncorrect', selectedAnswer: { value: false } })
    expect(viewSessionQuestion(session, 1).answer).toEqual({ mode: 'choice', choiceId: 'false', correct: false })
  })
  it('keeps a non-exam wordbook named by Server data without assigning TOEFL', () => {
    const catalog = fixtureBody<ServerOperationResponse<'listPublicWordbooks'>>('public-wordbook-catalog')
    const wordbook = mapRemoteWordbook({
      ...catalog.items[0],
      purposeCode: 'purpose-0123456789abcdef01234567',
      purposeName: '商务沟通',
      themeName: '会议与谈判',
      titleZh: '商务词汇',
      titleEn: 'Business Vocabulary',
      cover: { url: 'https://api.example.com/business-cover.webp', thumbnailUrl: 'https://api.example.com/business-thumb.webp' },
    })
    const track = mapRemoteReleaseItem(
      fixtureBody<Parameters<typeof mapRemoteReleaseItem>[0]>('public-release-item-with-both-question-types'),
    )

    expect(wordbook).toMatchObject({
      title: '商务词汇',
      description: catalog.items[0].description,
      coverUrl: 'https://api.example.com/business-cover.webp',
      thumbnailUrl: 'https://api.example.com/business-thumb.webp',
      purposeCode: 'purpose-0123456789abcdef01234567',
      purposeName: '商务沟通',
      themeName: '会议与谈判',
    })
    expect(wordbook.exam).toBeUndefined()
    expect(track.question?.exam).toBeUndefined()
    expect(track.frequencyByExam).toBeUndefined()
    expect(getTrackLearningPriority(track)).toBe(track.learningPriority)

    const examNamedPurpose = mapRemoteWordbook({
      ...catalog.items[0],
      titleZh: '原创阅读训练',
    })
    // The fixture purpose is named after an exam; it stays a purpose name, never an exam label.
    expect(examNamedPurpose.purposeName).toBe('托福')
    expect(examNamedPurpose.purposeCode).toMatch(/^purpose-[a-f0-9]{24}$/)
    expect(examNamedPurpose.exam).toBeUndefined()
  })

  it('carries no training direction fields in the locked contract', () => {
    for (const path of ['contracts/server/openapi.v1.json', 'contracts/server/fixtures.v1.json'])
      expect(readFileSync(path, 'utf8')).not.toMatch(/direction(Code|Name)/)
  })

  it.each([false, true])('reads current descriptions through the remote repository (authenticated=%s)', async (authenticated) => {
    const response = authenticated
      ? fixtureBody<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
      : fixtureBody<ServerOperationResponse<'listPublicWordbooks'>>('public-wordbook-catalog')
    const payload = structuredClone(response)
    const path = authenticated ? LEARNING_API_PATHS.personalWordbooks : LEARNING_API_PATHS.publicWordbooks
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest): Promise<Response> => {
        expect(request.path).toBe(path)
        return payload as Response
      },
    }, { authenticated })

    const wordbooks = await repository.listWordbooks()
    expect(wordbooks[0].description).toBe(payload.items[0].description)
    expect(wordbooks[0].description).not.toBe('')
    if (authenticated)
      expect(wordbooks[1].description).toBe('')

    // Metadata updates do not require a new release or a fixture fallback.
    payload.items[0].description = 'Updated wordbook description'
    expect((await repository.listWordbooks())[0]).toMatchObject({
      description: 'Updated wordbook description',
      releaseId: wordbooks[0].releaseId,
    })
    payload.items[0].description = null
    expect((await repository.listWordbooks())[0].description).toBe('')
  })

  it('matches the recorded source commit and immutable artifact hashes', () => {
    const source = JSON.parse(readFileSync('contracts/server/source.json', 'utf8')) as {
      commit: string
      openApiSha256: string
      fixturesSha256: string
      clientSchemaVersion: string
    }
    expect(source.commit).toBe('03f99b0f9839db70362c51cfa57e58e699859545')
    expect(source.clientSchemaVersion).toBe('client-content.v2')
    expect(sha256('contracts/server/openapi.v1.json')).toBe(source.openApiSha256)
    expect(sha256('contracts/server/fixtures.v1.json')).toBe(source.fixturesSha256)
  })

  it('contains the formal operations required by account and learning adapters', () => {
    const openapi = JSON.parse(readFileSync('contracts/server/openapi.v1.json', 'utf8')) as {
      paths: Record<string, Record<string, { operationId?: string }>>
    }
    const operations = Object.values(openapi.paths)
      .flatMap(path => Object.values(path))
      .map(operation => operation.operationId)
    expect(operations).toEqual(expect.arrayContaining([
      'loginWithWechat',
      'exchangeQqHandoff',
      'getMyLearningState',
      'appendTrainingEvent',
      'getReleaseItem',
      'getMyRewards',
      'setMyDailyGoal',
      'uploadMyAvatar',
      'reportQuestionProblem',
      'getCardReadingLike',
      'likeCardReading',
      'unlikeCardReading',
    ]))
  })

  it('maps both frozen question variants without exposing a solution before feedback', () => {
    const track = mapRemoteReleaseItem(
      fixtureBody<Parameters<typeof mapRemoteReleaseItem>[0]>('public-release-item-with-both-question-types'),
    )

    expect(track.questions?.map(question => question.questionType)).toEqual(['single-choice.v1', 'true-false.v1'])
    expect(track.cardReading?.paragraphs).toHaveLength(1)
    expect(track.cardReading?.title).toEqual(fixtureBody<Parameters<typeof mapRemoteReleaseItem>[0]>('public-release-item-with-both-question-types').cardReading.title)
    // API 11.3.0: related words arrive as domain items without DTO fields.
    expect(track.relatedVocabulary.length).toBeGreaterThan(0)
    expect(track.relatedVocabulary).toEqual(
      fixtureBody<Parameters<typeof mapRemoteReleaseItem>[0]>('public-release-item-with-both-question-types').relatedVocabulary,
    )
    const hidden = projectSessionQuestion(track.questions![0], false)
    const visible = projectSessionQuestion(track.questions![0], true)
    expect(hidden).not.toHaveProperty('solution')
    expect(hidden.choices.every(choice => choice.correct === undefined)).toBe(true)
    expect(visible.solution?.contextAnalysis).toBeTruthy()
  })

  it('submits only the learner answer and never a client-side correctness claim', () => {
    const session = {
      sessionId: 'session-1',
      version: 7,
      wordbookId: 'toefl',
      word: 'prized',
      questionNumber: 1,
      questionTotal: 2,
      answeredQuestionCount: 0,
      step: 'question' as const,
      answer: null,
      needsReview: false,
      completed: false,
      updatedAt: '2026-09-11T00:00:00.000Z',
    }

    const body = toRemoteEventBody(session, {
      type: 'answer',
      questionId: 'question-1',
      selectedOptionId: 'option-b',
    }, 'client-event-1')

    expect(body).toEqual({
      type: 'answer',
      clientEventId: 'client-event-1',
      expectedSessionVersion: 7,
      questionId: 'question-1',
      answer: { kind: 'singleChoice', selectedOptionId: 'option-b' },
    })
    expect(JSON.stringify(body)).not.toContain('correct')
  })

  it('uses the Server word state to start a review session when review is next', async () => {
    const catalog = fixtureBody<ServerOperationResponse<'listPublicWordbooks'>>('public-wordbook-catalog')
    const releaseItem = fixtureBody<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
    const sessionResponse = fixtureBody<ServerOperationResponse<'getTrainingSession'>>('authenticated-training-session')
    const requests: Array<{ path: string, body?: unknown }> = []
    const wordbook = catalog.items[0]
    let cardState: 'new' | 'inProgress' | 'completed' | 'review' | 'reviewing' | 'repeating' = 'new'
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        requests.push(request)
        if (request.path === LEARNING_API_PATHS.personalWordbooks) {
          return {
            activeWordbookId: wordbook.wordbookId,
            items: [{
              ...wordbook,
              learning: {
                completedWordCount: 1,
                hasLearningHistory: true,
                lastLearnedAt: '2026-09-11T00:00:00.000Z',
              },
            }],
            requestId: 'request-wordbooks',
          } as Response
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
            completed: ['completed', 'review', 'reviewing', 'repeating'].includes(cardState),
            contentUpdated: false,
            inProgressSession: ['inProgress', 'reviewing', 'repeating'].includes(cardState)
              ? { ...sessionResponse.session, status: 'inProgress', handledQuestionCount: 1, questionCount: 2 }
              : null,
            needsReviewCount: ['review', 'reviewing'].includes(cardState) ? 1 : 0,
            nextPurpose: ['review', 'reviewing'].includes(cardState) ? 'review' : 'practice',
            releaseId: releaseItem.releaseId,
            releaseItemId: releaseItem.releaseItemId,
            requestId: 'request-word-state',
            wordbookId: wordbook.wordbookId,
            wordId: releaseItem.wordId,
          } as Response
        }
        if (request.path === LEARNING_API_PATHS.sessions) {
          return {
            ...sessionResponse,
            session: { ...sessionResponse.session, purpose: 'review' },
          } as Response
        }
        throw new Error(`unexpected request: ${request.path}`)
      },
    }, { createId: () => 'idempotency-key' })

    await repository.listWordTracks()
    const key = { wordbookId: wordbook.wordbookId, word: releaseItem.word }
    expect(await repository.getWordCardProgress!(key)).toEqual({ completed: false, answeredQuestionCount: 0, questionTotal: 2, needsReviewCount: 0, hasInProgressSession: false, nextPurpose: 'practice' })
    cardState = 'inProgress'
    expect(await repository.getWordCardProgress!(key)).toEqual({ completed: false, answeredQuestionCount: 1, questionTotal: 2, needsReviewCount: 0, hasInProgressSession: true, nextPurpose: 'practice' })
    cardState = 'completed'
    expect(await repository.getWordCardProgress!(key)).toEqual({ completed: true, answeredQuestionCount: 0, questionTotal: 2, needsReviewCount: 0, hasInProgressSession: false, nextPurpose: 'practice' })
    cardState = 'reviewing'
    expect(await repository.getWordCardProgress!(key)).toMatchObject({ completed: true, hasInProgressSession: true, nextPurpose: 'review', answeredQuestionCount: 1 })
    cardState = 'repeating'
    expect(await repository.getWordCardProgress!(key)).toMatchObject({ completed: true, hasInProgressSession: true, nextPurpose: 'practice', answeredQuestionCount: 1 })
    cardState = 'review'
    expect(await repository.getWordCardProgress!(key)).toMatchObject({ completed: true, hasInProgressSession: false, nextPurpose: 'review', needsReviewCount: 1 })
    const session = await repository.getTrainingSession({
      wordbookId: wordbook.wordbookId,
      word: releaseItem.word,
    })

    expect(session.purpose).toBe('review')
    expect(requests.find(request => request.path === LEARNING_API_PATHS.sessions)?.body)
      .toMatchObject({ purpose: 'review' })
  })
})
