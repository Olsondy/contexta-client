import type { SessionAction, SessionState } from '@/types/session'

export const initialSessionState: SessionState = {
  step: 'question',
  questionNumber: 1,
  contextChoiceId: null,
  contextCorrect: null,
}

export function reduceSession(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'CHOOSE_CONTEXT':
      return state.step === 'question'
        ? {
            ...state,
            step: 'feedback',
            contextChoiceId: action.choiceId,
            contextCorrect: action.correct,
          }
        : state
    case 'SHOW_EXPLANATION':
      return state.step === 'feedback' ? { ...state, step: 'explanation' } : state
    case 'BACK_TO_FEEDBACK':
      return state.step === 'explanation' ? { ...state, step: 'feedback' } : state
    case 'NEXT_QUESTION':
      return state.step === 'feedback'
        ? {
            ...initialSessionState,
            questionNumber: Math.min(state.questionNumber + 1, Math.max(1, action.total)),
          }
        : state
    case 'RESET':
      return { ...initialSessionState }
  }
}
