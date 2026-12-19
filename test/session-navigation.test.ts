import { describe, expect, it, vi } from 'vitest'
import { createFixtureLearningRepository, createLearningDataFacade } from '../src/data/learning'
import { createSessionCursorStore } from '../src/domain/session-continuation'
import { viewSessionQuestion } from '../src/domain/session-navigation'

async function setup(completed = false) {
  const repository = createFixtureLearningRepository({ activeWordbookId: 'toefl' })
  const original = await repository.getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
  const question = original.questions![0]
  const session = {
    ...original,
    questionNumber: 3,
    questionTotal: 4,
    completed,
    version: 7,
    questions: [
      { ...question, position: 1, state: 'answeredIncorrect' as const, correct: false, selectedAnswer: { selectedOptionId: 'wrong-choice' } },
      { ...question, position: 2, state: 'revealed' as const, selectedAnswer: null },
      { ...question, position: 3, state: 'answeredCorrect' as const, correct: true, selectedAnswer: { value: false } },
      { ...question, position: 4, state: completed ? 'revealed' as const : 'pending' as const, selectedAnswer: null },
    ].map((item, index) => ({ ...item, questionId: `question-${index + 1}` })),
  }
  const submit = vi.fn(repository.submitTrainingEvent)
  const save = vi.fn(repository.saveTrainingSession)
  const learning = createLearningDataFacade({
    repository: { ...repository, getTrainingSession: async () => session, submitTrainingEvent: submit, saveTrainingSession: save },
  })
  await learning.startSession({ wordbookId: 'toefl', word: 'prized' })
  return { learning, session, submit, save }
}

describe('session question navigation', () => {
  it('restores wrong answers, reveals and false-valued judgment answers without writing facts', async () => {
    const { learning, session, submit, save } = await setup()
    expect(learning.viewSessionQuestion(1).answer).toEqual({ mode: 'choice', choiceId: 'wrong-choice', correct: false })
    expect((await learning.advanceSession()).answer).toEqual({ mode: 'revealed', choiceId: null, correct: false })
    expect((await learning.advanceSession()).answer).toEqual({ mode: 'choice', choiceId: 'false', correct: true })
    const pending = await learning.advanceSession()
    expect(pending).toMatchObject({ questionNumber: 4, answer: null, step: 'question', version: 7, completed: false })
    expect(pending.questions).toEqual(session.questions)
    expect(submit).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('preserves completed sessions while browsing every question', async () => {
    const { learning, submit, save } = await setup(true)
    expect(learning.viewSessionQuestion(1).completed).toBe(true)
    for (const position of [2, 3, 4])
      expect(await learning.advanceSession()).toMatchObject({ completed: true, questionNumber: position, version: 7 })
    expect((await learning.advanceSession()).questionNumber).toBe(4)
    expect(submit).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  it('ignores unavailable positions and leaves the original snapshot untouched', async () => {
    const { session } = await setup()
    expect(viewSessionQuestion(session, 0)).toBe(session)
    expect(viewSessionQuestion(session, 5)).toBe(session)
    expect(viewSessionQuestion(session, 1).questionNumber).toBe(1)
    expect(session.questionNumber).toBe(3)
  })
})

describe('presentation cursor across page destruction', () => {
  it('restores by question identity and rejects other owners, sessions and releases', async () => {
    const { session } = await setup()
    session.sessionId = 'session-a'
    session.releaseId = 'release-a'
    const cursors = createSessionCursorStore()
    cursors.save('owner-a', session, true, true)
    expect(cursors.restore('owner-a', session)).toEqual({ position: 3, explanation: true, translations: true })
    expect(cursors.restore('owner-b', session)).toBeNull()
    expect(cursors.restore('owner-a', { ...session, sessionId: 'session-b' })).toBeNull()
    expect(cursors.restore('owner-a', { ...session, releaseId: 'release-b' })).toBeNull()
    const reordered = { ...session, questions: session.questions!.map(question => ({ ...question, position: question.position + 1 })) }
    expect(cursors.restore('owner-a', reordered)?.position).toBe(4)
    cursors.clear()
    expect(cursors.restore('owner-a', session)).toBeNull()
  })

  it('does not expose explanation when the restored question is pending', async () => {
    const { session } = await setup()
    session.sessionId = 'session-a'
    session.questionNumber = 4
    const cursors = createSessionCursorStore()
    cursors.save('owner', session, true, false)
    expect(cursors.restore('owner', session)).toEqual({ position: 4, explanation: false, translations: false })
  })
})
