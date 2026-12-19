// Client ADR 0035: a learner reports a problem with the current practice question. The report is
// not a learning fact; it never changes answering, timing, XP or review marks.

export const QUESTION_REPORT_CATEGORIES = [
  { id: 'answer_wrong', label: '答案有误' },
  { id: 'question_problem', label: '原文、题目或选项有问题' },
  { id: 'explanation_unclear', label: '解析看不懂' },
  { id: 'translation_wrong', label: '翻译有误' },
  { id: 'audio_problem', label: '发音或音频有问题' },
  { id: 'other', label: '其他' },
] as const

export type QuestionReportCategory = typeof QUESTION_REPORT_CATEGORIES[number]['id']

export const QUESTION_REPORT_NOTE_MAX_LENGTH = 200

/** "其他" says nothing on its own, so the learner must describe the problem (2026-11-15). */
export function requiresReportNote(category: QuestionReportCategory | null): boolean {
  return category === 'other'
}

/** Characters as the Server counts them (code points), so emoji count once. */
export function countReportNote(note: string): number {
  return [...note].length
}

/** Trimmed note, or null when nothing but whitespace was typed. */
export function normalizeReportNote(note: string): string | null {
  const trimmed = note.trim()
  return trimmed || null
}

export interface QuestionReportTarget {
  sessionId: string
  questionId: string
}

export interface QuestionReportInput extends QuestionReportTarget {
  category: QuestionReportCategory
  note: string | null
  /** Reused for retries of the same submission. */
  idempotencyKey: string
}

export class QuestionReportLimitError extends Error {
  readonly code = 'REPORT_LIMIT_REACHED'

  constructor() {
    super('今天反馈次数已达上限，明天再试')
    this.name = 'QuestionReportLimitError'
  }
}
