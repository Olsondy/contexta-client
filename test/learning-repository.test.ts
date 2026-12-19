import { describe, expect, it } from 'vitest'
import {
  createFixtureLearningRepository,
  createLearningDataFacade,
  createMemoryLearningPersistence,
  createRemoteLearningRepository,
  RemoteLearningNotConfiguredError,
} from '../src/data/learning'

const referenceDate = new Date(2026, 7, 11, 12)
const now = () => new Date(referenceDate)

describe('fixture learning repository', () => {
  it('keeps fixture learning facts deterministic', async () => {
    const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl', now })
    const [wordbooks, tracks, session, bookmarks] = await Promise.all([
      repository.listWordbooks(),
      repository.listWordTracks(),
      repository.getTrainingSession({ wordbookId: 'toefl', word: 'prized' }),
      repository.listBookmarks(),
    ])

    expect(wordbooks.map(item => item.id)).toEqual(['ielts', 'toefl'])
    expect(tracks.every(item => item.releaseId === 'fixture-editorial-v3')).toBe(true)
    expect(session.questions).toHaveLength(1)
    expect(bookmarks.map(item => item.word)).toEqual(['prized', 'congratulation', 'prize'])
  })

  it('persists completion without allowing it to regress', async () => {
    const persistence = createMemoryLearningPersistence()
    const repository = createFixtureLearningRepository({ persistence, now })
    const session = await repository.getTrainingSession({ wordbookId: 'ielts', word: 'congratulation' })
    await repository.saveTrainingSession({
      ...session,
      answeredQuestionCount: session.questionTotal,
      completed: true,
    })
    await repository.saveTrainingSession({ ...session, answeredQuestionCount: 0, completed: false })

    expect((await repository.getProgress('ielts')).words.find(item => item.word === 'congratulation'))
      .toMatchObject({ completed: true })
  })
})

describe('learning data facade', () => {
  it('submits only the selected answer and derives fixture correctness from frozen content', async () => {
    const learning = createLearningDataFacade({
      repository: createFixtureLearningRepository({ activeWordbookId: 'toefl', now }),
      now,
    })
    await learning.bootstrap()
    await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
    const { session: answered } = await learning.answerSession({ choiceId: 'valued' })

    expect(answered).toMatchObject({
      step: 'feedback',
      answer: { choiceId: 'valued', correct: true },
    })
  })

  it('keeps skip pending, incomplete and out of needs-review', async () => {
    const learning = createLearningDataFacade({
      repository: createFixtureLearningRepository({ activeWordbookId: 'toefl', now }),
      now,
    })
    await learning.bootstrap()
    const before = await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
    const skipped = await learning.advanceSession()

    expect(skipped).toMatchObject({
      answeredQuestionCount: before.answeredQuestionCount,
      completed: false,
      needsReview: false,
      step: 'question',
    })
    expect(skipped.questions?.[0]).toMatchObject({ state: 'pending', needsReview: false })
  })

  it('marks reveal as review-needed while allowing the frozen question to complete', async () => {
    const learning = createLearningDataFacade({
      repository: createFixtureLearningRepository({ activeWordbookId: 'toefl', now }),
      now,
    })
    await learning.bootstrap()
    await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
    const { session: revealed } = await learning.revealSessionAnswer()
    expect(revealed).toMatchObject({ needsReview: true, completed: true, answer: { mode: 'revealed' } })
  })

  it('keeps the remote implementation inert without an injected transport', async () => {
    await expect(createRemoteLearningRepository().listWordbooks()).rejects.toBeInstanceOf(RemoteLearningNotConfiguredError)
  })
})
