import { describe, expect, it } from 'vitest'
import { confirmedXpGain, correctAnswerXpGain, isAnsweredCorrectly, questionXpPreviewAmount } from '../src/domain/rewards'

describe('confirmed XP gain', () => {
  it('shows the grant the Server confirmed for a fresh event', () => {
    expect(confirmedXpGain({ eventXpGranted: 2, replayed: false })).toBe(2)
  })

  it.each([
    ['no confirmed reward', null],
    ['a zero grant', { eventXpGranted: 0, replayed: false }],
    ['an idempotent replay', { eventXpGranted: 2, replayed: true }],
  ])('stays quiet for %s', (_, reward) => {
    expect(confirmedXpGain(reward)).toBeNull()
  })
})

describe('correct answer XP cue', () => {
  const fresh = { eventXpGranted: 6, replayed: false }
  const question = (state: 'pending' | 'answeredCorrect' | 'answeredIncorrect' | 'revealed') => ({
    questionNumber: 2,
    answer: null,
    questions: [
      { position: 1, state: 'answeredIncorrect' as const },
      { position: 2, state },
    ],
  })

  it('floats the confirmed grant for a correct answer', () => {
    expect(correctAnswerXpGain({ session: question('answeredCorrect'), reward: fresh })).toBe(6)
  })

  it.each([
    ['a wrong answer', question('answeredIncorrect')],
    ['a reveal', question('revealed')],
  ])('stays quiet for %s even though base XP was granted', (_, session) => {
    expect(correctAnswerXpGain({ session, reward: fresh })).toBeNull()
  })

  it.each([
    ['an idempotent replay', { eventXpGranted: 6, replayed: true }],
    ['a zero grant', { eventXpGranted: 0, replayed: false }],
    ['a conflict recovery without a confirmed reward', null],
  ])('stays quiet for a correct answer with %s', (_, reward) => {
    expect(correctAnswerXpGain({ session: question('answeredCorrect'), reward })).toBeNull()
  })

  it('reads the current answer when the session carries no question states', () => {
    expect(isAnsweredCorrectly({ questionNumber: 1, answer: { mode: 'choice', correct: true } })).toBe(true)
    expect(isAnsweredCorrectly({ questionNumber: 1, answer: { mode: 'choice', correct: false } })).toBe(false)
    expect(isAnsweredCorrectly({ questionNumber: 1, answer: { mode: 'revealed', correct: false } })).toBe(false)
    expect(isAnsweredCorrectly({ questionNumber: 1, answer: null })).toBe(false)
  })
})

describe('per-question XP preview', () => {
  it('shows what a correct answer would grant: the base plus the correct bonus', () => {
    expect(questionXpPreviewAmount({ base: 1, correctBonus: 5, claimedToday: false })).toBe(6)
    expect(questionXpPreviewAmount({ base: 1, correctBonus: 0, claimedToday: false })).toBe(1)
  })

  it.each([
    ['a question already counted today', { base: 0, correctBonus: 0, claimedToday: true }],
    ['a zero preview', { base: 0, correctBonus: 0, claimedToday: false }],
    ['a missing preview', null],
    ['a preview that was never provided', undefined],
  ])('shows nothing for %s', (_, preview) => {
    expect(questionXpPreviewAmount(preview)).toBeNull()
  })
})
