import type { GoalAnswers } from '@/domain/goal-plan'
import { isGoalAnswer } from '@/domain/goal-plan'

export function createGoalAnswerDraft(storage: {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
}, owner: string) {
  const key = `ctxa.goal-answer-draft.v1.${owner}`
  return {
    read(): Partial<GoalAnswers> {
      try {
        const value = storage.getStorageSync(key)
        if (!value || typeof value !== 'object')
          return {}
        const draft = value as Record<string, unknown>
        return { schedule: isGoalAnswer(draft.schedule) ? draft.schedule : undefined, intensity: isGoalAnswer(draft.intensity) ? draft.intensity : undefined }
      }
      catch { return {} }
    },
    write(value: Partial<GoalAnswers>) {
      try {
        storage.setStorageSync(key, value)
      }
      catch { /* The in-memory draft survives; storage never establishes completion. */ }
    },
  }
}
