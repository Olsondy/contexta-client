import type { LearningDataFacade } from '@/data/learning'
import type { GoalTargets } from '@/domain/goal-plan'
import { showToast } from '@/services/toast'

export function useGoalPlanEditor(learning: Pick<LearningDataFacade, 'updateGoalPlan'>) {
  const open = ref(false)
  const saving = ref(false)
  const error = ref('')
  let generation = 0
  return {
    open,
    saving,
    error,
    reset() {
      generation++
      open.value = false
      saving.value = false
      error.value = ''
    },
    show() {
      error.value = ''
      open.value = true
    },
    close() {
      if (!saving.value)
        open.value = false
    },
    async save(targets: GoalTargets, enabled: boolean) {
      if (saving.value)
        return
      const version = generation
      saving.value = true
      error.value = ''
      try {
        await learning.updateGoalPlan(targets, enabled)
        if (version !== generation)
          return
        open.value = false
        showToast(enabled ? '每日目标已保存' : '已关闭每日目标')
      }
      catch {
        if (version === generation)
          error.value = '目标没有保存，请重试。'
      }
      finally {
        if (version === generation)
          saving.value = false
      }
    },
  }
}
