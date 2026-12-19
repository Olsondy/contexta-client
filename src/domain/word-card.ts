export interface WordCardProgress {
  completed: boolean
  answeredQuestionCount: number
  questionTotal: number
  needsReviewCount: number
  hasInProgressSession: boolean
  nextPurpose: 'practice' | 'review'
}

export function getWordCardActionLabel(progress: WordCardProgress | null): string {
  if (!progress)
    return '进入练习'
  if (progress.hasInProgressSession) {
    const action = progress.nextPurpose === 'review' ? '继续复习' : '继续学习'
    return `${action} · ${progress.answeredQuestionCount} / ${progress.questionTotal} 题`
  }
  if (progress.nextPurpose === 'review')
    return `复习错题 · ${progress.needsReviewCount} 道题`
  if (progress.completed)
    return `再练一次 · ${progress.questionTotal} 道题`
  return `开始学习 · ${progress.questionTotal} 道题`
}
