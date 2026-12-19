import type { Ref } from 'vue'
import type { LearningDataFacade } from '@/data/learning/facade'
import type { TrainingSession } from '@/data/learning/models'
import type { ResumeEntry } from '@/domain/resume'
import { computed, ref, watch } from 'vue'
import { progressDrawerCount } from '@/composables/progressDrawer'
import { groupResumeEntries } from '@/domain/resume'

/**
 * The progress drawer opened in place on the practice page (Client ADR 0042): the group being
 * answered is pinned on top, every other unfinished group of the wordbook follows by time.
 */
export function useSessionProgressDrawer(options: {
  learning: LearningDataFacade
  owner: Ref<string | null>
  session: Ref<TrainingSession | null>
}) {
  const open = ref(false)
  const entries = ref<ResumeEntry[]>([])
  const loading = ref(false)
  const failed = ref(false)
  const now = ref(new Date())
  let request = 0

  const current = computed<ResumeEntry | null>(() => {
    const session = options.session.value
    if (!session || session.completed)
      return null
    return {
      wordbookId: session.wordbookId,
      word: session.word,
      purpose: session.purpose ?? 'practice',
      handled: session.answeredQuestionCount,
      total: session.questionTotal,
      lastActivityAt: session.updatedAt,
    }
  })
  const others = computed(() => entries.value.filter(entry => entry.word !== current.value?.word))
  const sections = computed(() => groupResumeEntries(others.value, now.value))
  /** The badge: every unfinished group of the wordbook, the one in hand included. */
  const count = computed(() => {
    const value = progressDrawerCount.value
    return value && value.accountId === options.owner.value ? value.count : 0
  })

  async function load() {
    const owner = options.owner.value
    const wordbookId = options.session.value?.wordbookId
    if (!owner || !wordbookId)
      return
    const ticket = ++request
    loading.value = true
    failed.value = false
    try {
      const list = await options.learning.listResumeEntries(wordbookId)
      if (ticket !== request || options.owner.value !== owner)
        return
      entries.value = list
      now.value = new Date()
      const inList = list.some(entry => entry.word === current.value?.word)
      progressDrawerCount.value = { accountId: owner, count: list.length + (current.value && !inList ? 1 : 0) }
    }
    catch {
      if (ticket === request)
        failed.value = true
    }
    finally {
      if (ticket === request)
        loading.value = false
    }
  }

  function toggle() {
    open.value = !open.value
    if (open.value) {
      now.value = new Date()
      void load()
    }
  }

  function close() {
    open.value = false
  }

  // The badge needs the count before the drawer is ever opened.
  watch(() => [options.owner.value, options.session.value?.wordbookId, options.session.value?.word], () => void load(), { immediate: true })

  return { open, current, sections, count, loading, failed, now, load, toggle, close }
}
