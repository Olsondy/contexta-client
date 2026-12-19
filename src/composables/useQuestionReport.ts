import type { QuestionReportCategory, QuestionReportInput, QuestionReportTarget } from '@/domain/question-report'
import { computed, ref } from 'vue'
import {
  countReportNote,
  normalizeReportNote,
  QUESTION_REPORT_NOTE_MAX_LENGTH,
  QuestionReportLimitError,
  requiresReportNote,
} from '@/domain/question-report'

export type QuestionReportFailure = 'failed' | 'limit'

export interface UseQuestionReportOptions {
  submit: (input: QuestionReportInput) => Promise<void>
  createId?: () => string
  /** Called once a report is accepted (new or already open), after the sheet has closed. */
  onReported?: () => void
}

function createLocalId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 3) | 8).toString(16)
  })
}

const targetKey = (target: QuestionReportTarget) => `${target.sessionId}:${target.questionId}`

/**
 * Sheet state for Client ADR 0035. Reported questions are remembered for this page only. A retry of
 * the same submission reuses its idempotency key; changing the category or note starts a new one.
 */
export function useQuestionReport(options: UseQuestionReportOptions) {
  const createId = options.createId ?? createLocalId
  const open = ref(false)
  const target = ref<QuestionReportTarget | null>(null)
  const category = ref<QuestionReportCategory | null>(null)
  const note = ref('')
  const submitting = ref(false)
  const failure = ref<QuestionReportFailure | null>(null)
  const reported = ref<string[]>([])
  let attempt: { signature: string, key: string } | null = null

  const noteLength = computed(() => countReportNote(note.value))
  const noteRequired = computed(() => requiresReportNote(category.value))
  const canSubmit = computed(() => (
    category.value !== null
    && (!noteRequired.value || normalizeReportNote(note.value) !== null)
    && !submitting.value
    && failure.value !== 'limit'
    && noteLength.value <= QUESTION_REPORT_NOTE_MAX_LENGTH
  ))

  function isReported(value: QuestionReportTarget | null | undefined) {
    return Boolean(value) && reported.value.includes(targetKey(value!))
  }

  function openFor(value: QuestionReportTarget | null | undefined) {
    if (!value || isReported(value) || open.value)
      return
    target.value = { ...value }
    category.value = null
    note.value = ''
    failure.value = null
    attempt = null
    open.value = true
  }

  function close() {
    if (!submitting.value)
      open.value = false
  }

  function chooseCategory(value: QuestionReportCategory) {
    if (submitting.value)
      return
    category.value = value
    if (failure.value === 'failed')
      failure.value = null
  }

  function setNote(value: string) {
    if (submitting.value)
      return
    note.value = value
    if (failure.value === 'failed')
      failure.value = null
  }

  async function submit() {
    const current = target.value
    if (!current || !canSubmit.value || category.value === null)
      return
    const input = { ...current, category: category.value, note: normalizeReportNote(note.value) }
    const signature = JSON.stringify(input)
    if (attempt?.signature !== signature)
      attempt = { signature, key: createId() }

    submitting.value = true
    failure.value = null
    try {
      await options.submit({ ...input, idempotencyKey: attempt.key })
      reported.value = [...reported.value, targetKey(current)]
      submitting.value = false
      open.value = false
      options.onReported?.()
    }
    catch (error) {
      submitting.value = false
      failure.value = error instanceof QuestionReportLimitError ? 'limit' : 'failed'
    }
  }

  return {
    open,
    category,
    note,
    noteLength,
    noteRequired,
    submitting,
    failure,
    canSubmit,
    isReported,
    openFor,
    close,
    chooseCategory,
    setNote,
    submit,
  }
}
