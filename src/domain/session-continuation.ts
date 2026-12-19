import type { TrainingSession } from '@/data/learning/models'

export interface SessionCursor {
  accountId: string
  sessionId: string
  releaseId?: string
  releaseItemId?: string
  wordbookId: string
  word: string
  questionId: string
  explanation: boolean
  translations: boolean
}

/** Presentation only. A freshly validated session remains the authority. */
export function createSessionCursorStore() {
  let cursor: SessionCursor | null = null
  return {
    clear() { cursor = null },
    read(accountId: string): SessionCursor | null {
      return cursor?.accountId === accountId ? { ...cursor } : null
    },
    save(accountId: string, session: TrainingSession, explanation: boolean, translations: boolean) {
      const question = session.questions?.find(item => item.position === session.questionNumber)
      if (!session.sessionId || !question || session.status === 'revoked' || session.status === 'superseded')
        return
      cursor = {
        accountId,
        sessionId: session.sessionId,
        releaseId: session.releaseId,
        releaseItemId: session.releaseItemId,
        wordbookId: session.wordbookId,
        word: session.word,
        questionId: question.questionId,
        explanation,
        translations,
      }
    },
    restore(accountId: string, session: TrainingSession) {
      if (!cursor || cursor.accountId !== accountId || cursor.sessionId !== session.sessionId
        || cursor.releaseId !== session.releaseId || cursor.releaseItemId !== session.releaseItemId
        || cursor.wordbookId !== session.wordbookId || cursor.word !== session.word
        || session.status === 'revoked' || session.status === 'superseded') {
        return null
      }
      const question = session.questions?.find(item => item.questionId === cursor?.questionId)
      if (!question)
        return null
      return {
        position: question.position,
        explanation: cursor.explanation && question.state !== 'pending',
        translations: cursor.translations,
      }
    },
  }
}

export const sessionCursorStore = createSessionCursorStore()
