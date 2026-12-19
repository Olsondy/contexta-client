export type SessionStep = 'question' | 'feedback' | 'explanation'

export interface ContextChoice {
  id: string
  label: string
  translation: string
  analysis: string
  correct: boolean
}

export interface DistractorComparison {
  overview: string
  correctPoint: string
  distractorPoint: string
  conclusion: string
}

export interface LearningQuestion {
  exam?: 'TOEFL' | 'IELTS'
  source: string
  passageBefore: string
  highlightedText: string
  passageAfter: string
  prompt: string
  promptTranslation: string
  choices: ContextChoice[]
  translation: string
  contextAnalysis: string
  closestDistractorChoiceId: string
  distractorComparison: DistractorComparison
}

export interface SessionState {
  step: SessionStep
  questionNumber: number
  contextChoiceId: string | null
  contextCorrect: boolean | null
}

export type SessionAction
  = | { type: 'CHOOSE_CONTEXT', choiceId: string, correct: boolean }
    | { type: 'SHOW_EXPLANATION' }
    | { type: 'BACK_TO_FEEDBACK' }
    | { type: 'NEXT_QUESTION', total: number }
    | { type: 'RESET' }
