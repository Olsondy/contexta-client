import { describe, expect, it } from 'vitest'
import { blankChoiceState } from '../src/domain/session-presentation'

const choices = [{ id: 'true', correct: true }, { id: 'false', correct: false }]
function state(selectedChoiceId: string | null, answered = false, revealed = false) {
  return blankChoiceState({ choices, selectedChoiceId, answered, revealed })
}

describe('blank choice state', () => {
  it('offers both words, then holds the pick while it saves', () => {
    expect(state(null)).toEqual({ value: null, status: 'idle' })
    expect(state('false')).toEqual({ value: 'false', status: 'pending' })
  })

  it('keeps the picked word when it is wrong', () => {
    expect(state('false', true)).toEqual({ value: 'false', status: 'incorrect' })
    expect(state('true', true)).toEqual({ value: 'true', status: 'correct' })
  })

  it('shows the answer only when the learner revealed it', () => {
    expect(state(null, true, true)).toEqual({ value: 'true', status: 'revealed' })
  })
})
