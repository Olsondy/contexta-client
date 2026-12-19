import type { TrainingSession } from '@/data/learning/models'

/** Move only the local viewing cursor; learning facts and completion stay server-owned. */
export function viewSessionQuestion(session: TrainingSession, position: number): TrainingSession {
  const question = session.questions?.find(item => item.position === position)
  if (!question)
    return session

  const selected = question.selectedAnswer
  const answer = question.state === 'revealed'
    ? { mode: 'revealed' as const, choiceId: null, correct: false }
    : question.state !== 'pending' && selected
      ? {
          mode: 'choice' as const,
          choiceId: 'selectedOptionId' in selected ? selected.selectedOptionId : String(selected.value),
          correct: question.correct === true,
        }
      : null
  return { ...session, questionNumber: position, answer, step: answer ? 'feedback' : 'question' }
}
