import type { LearningDataFacade } from '@/data/learning'
import { ref } from 'vue'
import { showToast } from '@/services/toast'

/**
 * Open state and saving for the shared daily-goal drawer. The facade publishes the Server's reply, so
 * every goal form on the page updates from the same snapshot; a failed save keeps the drawer and its
 * draft open for another try.
 */
export function useDailyGoalEditor(learning: Pick<LearningDataFacade, 'getSnapshot' | 'loadGrowth' | 'setDailyGoal'>) {
  const open = ref(false)
  const saving = ref(false)
  const error = ref('')
  // Each save owns a token; an account switch retires it, so a late reply cannot touch a new drawer.
  let saveToken = 0

  function openEditor() {
    error.value = ''
    open.value = true
    // Saving needs the account overview; a page that only has the event reward loads it now.
    if (!learning.getSnapshot().growthReady)
      learning.loadGrowth().catch(() => {})
  }

  function close() {
    if (!saving.value)
      open.value = false
  }

  async function save(goal: number | null) {
    if (saving.value)
      return
    const token = ++saveToken
    saving.value = true
    error.value = ''
    try {
      // A page that opened the drawer from the completing event may still be reading the overview.
      if (!learning.getSnapshot().growthReady)
        await learning.loadGrowth()
      await learning.setDailyGoal(goal)
      if (token !== saveToken)
        return
      open.value = false
      showToast(goal === null ? '已关闭每日目标' : `每天 ${goal} 题`)
    }
    catch {
      if (token === saveToken)
        error.value = '目标没有保存，请重试。'
    }
    finally {
      if (token === saveToken)
        saving.value = false
    }
  }

  /** Account switches and sign-outs drop any open drawer. */
  function reset() {
    saveToken++
    open.value = false
    saving.value = false
    error.value = ''
  }

  return { open, saving, error, openEditor, close, save, reset }
}
