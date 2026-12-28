import type { LearningQuestionV1 } from '@/domain/learning-content'
import type { ChallengeQuestion } from '@/domain/share-challenge'

export interface SessionChoicePresentation {
  id: string
  label: string
  translation: string
  analysis?: string
  correct?: boolean
}

export interface SessionQuestionPresentation {
  questionType: LearningQuestionV1['questionType']
  questionId: string
  source: '非官方内容'
  segments: Array<{ type: 'text' | 'target', text: string }>
  translation: string
  prompt: string
  promptTranslation: string
  choices: SessionChoicePresentation[]
  solution?: {
    contextAnalysis: string
    closestDistractorChoiceId?: string
    distractorComparison?: {
      overview: string
      correctPoint: string
      distractorPoint: string
      conclusion: string
    }
  }
}

/** Choices and text alone until the solution is visible; a challenge question has none before answering. */
export function projectSessionQuestion(
  question: LearningQuestionV1 | ChallengeQuestion,
  solutionVisible: boolean,
): SessionQuestionPresentation {
  const unsolved = projectUnsolvedQuestion(question)
  if (!solutionVisible || !('solution' in question))
    return unsolved
  if (question.questionType === 'true-false.v1') {
    const answer = question.solution.answer.value
    return {
      ...unsolved,
      choices: unsolved.choices.map(choice => ({ ...choice, correct: choice.id === String(answer) })),
      solution: { contextAnalysis: question.solution.explanationZh },
    }
  }

  const analyses = new Map(question.solution.optionAnalyses.map(item => [item.optionId, item.explanationZh]))
  const comparison = question.solution.distractorComparison
  return {
    ...unsolved,
    choices: unsolved.choices.map(choice => ({
      ...choice,
      correct: choice.id === question.solution.answer.optionId,
      analysis: analyses.get(choice.id) ?? '',
    })),
    solution: {
      contextAnalysis: question.solution.explanationZh,
      closestDistractorChoiceId: comparison.distractorOptionId,
      distractorComparison: {
        overview: comparison.overviewZh,
        correctPoint: comparison.correctPointZh,
        distractorPoint: comparison.distractorPointZh,
        conclusion: comparison.conclusionZh,
      },
    },
  }
}

function projectUnsolvedQuestion(question: LearningQuestionV1 | ChallengeQuestion): SessionQuestionPresentation {
  const base = {
    questionType: question.questionType,
    questionId: question.questionId,
    source: '非官方内容' as const,
    segments: question.context.segments.map(segment => ({ ...segment })),
    translation: question.context.translationZh,
  }
  if (question.questionType === 'true-false.v1') {
    return {
      ...base,
      prompt: question.statement.en,
      promptTranslation: question.statement.zh,
      choices: [
        { id: 'true', label: '相符', translation: '符合原文' },
        { id: 'false', label: '不符', translation: '不符合原文' },
      ],
    }
  }
  return {
    ...base,
    prompt: question.prompt.en,
    promptTranslation: question.prompt.zh,
    choices: question.options.map(option => ({ id: option.optionId, label: option.text.en, translation: option.text.zh })),
  }
}

export type BlankChoiceStatus = 'idle' | 'pending' | 'correct' | 'incorrect' | 'revealed'

/** What the brackets of a true-or-false question hold: the learner's own word, or the answer once revealed. */
export function blankChoiceState(input: {
  choices: Pick<SessionChoicePresentation, 'id' | 'correct'>[]
  selectedChoiceId: string | null
  answered: boolean
  revealed: boolean
}): { value: string | null, status: BlankChoiceStatus } {
  const selected = input.choices.find(choice => choice.id === input.selectedChoiceId)
  if (!input.answered)
    return { value: selected?.id ?? null, status: selected ? 'pending' : 'idle' }
  if (selected && !input.revealed)
    return { value: selected.id, status: selected.correct ? 'correct' : 'incorrect' }
  return { value: input.choices.find(choice => choice.correct)?.id ?? null, status: 'revealed' }
}
