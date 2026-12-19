import { describe, expect, it } from 'vitest'
import { initialSessionState, reduceSession } from '../src/domain/session'

describe('exam session reducer', () => {
  it('moves from the question to feedback and explanation', () => {
    const feedback = reduceSession(initialSessionState, {
      type: 'CHOOSE_CONTEXT',
      choiceId: 'uncommon',
      correct: false,
    })
    const explanation = reduceSession(feedback, { type: 'SHOW_EXPLANATION' })

    expect(feedback).toMatchObject({
      step: 'feedback',
      contextChoiceId: 'uncommon',
      contextCorrect: false,
    })
    expect(explanation.step).toBe('explanation')
  })

  it('returns from the explanation without losing the answer', () => {
    const feedback = {
      ...initialSessionState,
      step: 'feedback' as const,
      contextChoiceId: 'valued',
      contextCorrect: true,
    }
    const explanation = reduceSession(feedback, { type: 'SHOW_EXPLANATION' })
    const returned = reduceSession(explanation, { type: 'BACK_TO_FEEDBACK' })

    expect(returned).toMatchObject({
      step: 'feedback',
      contextChoiceId: 'valued',
      contextCorrect: true,
    })
  })

  it('starts the next question with a clean answer', () => {
    const feedback = {
      ...initialSessionState,
      step: 'feedback' as const,
      contextChoiceId: 'valued',
      contextCorrect: true,
    }
    const next = reduceSession(feedback, { type: 'NEXT_QUESTION', total: 6 })

    expect(next).toEqual({
      ...initialSessionState,
      questionNumber: 2,
    })
  })

  it('does not advance beyond the current word question set', () => {
    const feedback = {
      ...initialSessionState,
      step: 'feedback' as const,
      questionNumber: 4,
      contextChoiceId: 'building',
      contextCorrect: true,
    }

    expect(reduceSession(feedback, { type: 'NEXT_QUESTION', total: 4 }).questionNumber).toBe(4)
  })

  it('ignores actions that do not belong to the current step', () => {
    const unchanged = reduceSession(initialSessionState, { type: 'SHOW_EXPLANATION' })

    expect(unchanged).toBe(initialSessionState)
  })
})
