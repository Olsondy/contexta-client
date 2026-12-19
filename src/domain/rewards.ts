/**
 * XP to cue next to the question progress for one accepted answer or reveal. Only a fresh, positive
 * grant the Server confirmed earns the cue: a zero grant, an idempotent replay, or a session re-read
 * after a version conflict (no confirmed reward) stay quiet, so feedback never overstates the account.
 */
export function confirmedXpGain(reward: { eventXpGranted: number, replayed: boolean } | null): number | null {
  if (!reward || reward.replayed || reward.eventXpGranted <= 0)
    return null
  return reward.eventXpGranted
}

interface AnsweredSessionState {
  questionNumber: number
  answer: { mode: 'choice' | 'revealed', correct: boolean } | null
  questions?: { position: number, state: 'pending' | 'answeredCorrect' | 'answeredIncorrect' | 'revealed' }[]
}

/** Whether the current question was answered, not revealed, and the answer was right. */
export function isAnsweredCorrectly(session: AnsweredSessionState): boolean {
  const current = session.questions?.find(item => item.position === session.questionNumber)
  if (current)
    return current.state === 'answeredCorrect'
  return session.answer?.mode === 'choice' && session.answer.correct
}

/**
 * The answer page floats `+N XP` only for a correct answer. Wrong answers and reveals still earn the
 * base XP, but silently, so the cue reads as a reward for getting it right.
 */
export function correctAnswerXpGain(outcome: {
  session: AnsweredSessionState
  reward: { eventXpGranted: number, replayed: boolean } | null
}): number | null {
  return isAnsweredCorrectly(outcome.session) ? confirmedXpGain(outcome.reward) : null
}

/**
 * The "+N XP" preview for one question (ADR 0025): what a correct answer would grant, as the Server
 * previewed it. Nothing shows once the question was counted today, when the preview is zero, or when
 * there is no preview at all; the client never estimates an amount.
 */
export function questionXpPreviewAmount(preview: { base: number, correctBonus: number, claimedToday: boolean } | null | undefined): number | null {
  if (!preview || preview.claimedToday)
    return null
  const amount = preview.base + preview.correctBonus
  return amount > 0 ? amount : null
}
