import type {
  LearningActivityDay,
  LearningBookmark,
  LearningProgress,
  SetBookmarkInput,
  TrainingSession,
  WordLearningProgress,
} from './models'
import type { WordbookId } from '@/domain/wordbooks'
import { cloneLearningQuestion } from '@/domain/learning-content'

export interface PersistedLearningStateV1 {
  version: 1
  activeWordbookId: WordbookId | null
  sessions: Record<string, TrainingSession>
  progress: Record<WordbookId, LearningProgress>
  bookmarks: LearningBookmark[]
  activity: Record<WordbookId, LearningActivityDay[]>
}

export function getTrainingSessionKey(wordbookId: WordbookId, word: string): string {
  return `${wordbookId}:${word.trim().toLowerCase()}`
}

export function formatLocalDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function normalizeTrainingSession(session: TrainingSession): TrainingSession {
  const questionTotal = Math.max(1, Math.trunc(session.questionTotal))
  const answeredQuestionCount = Math.min(
    questionTotal,
    Math.max(0, Math.trunc(session.answeredQuestionCount)),
  )

  return {
    ...session,
    questions: session.questions?.map(question => cloneLearningQuestion(question)),
    answer: session.answer
      ? {
          mode: session.answer.mode ?? 'choice',
          choiceId: session.answer.choiceId,
          correct: session.answer.correct,
        }
      : null,
    needsReview: session.needsReview ?? false,
    word: session.word.trim(),
    questionNumber: Math.min(questionTotal, Math.max(1, Math.trunc(session.questionNumber))),
    questionTotal,
    answeredQuestionCount,
    completed: session.completed || answeredQuestionCount >= questionTotal,
  }
}

export function cloneLearningState(state: PersistedLearningStateV1): PersistedLearningStateV1 {
  return {
    version: 1,
    activeWordbookId: state.activeWordbookId,
    sessions: Object.fromEntries(
      Object.entries(state.sessions).map(([key, session]) => [
        key,
        normalizeTrainingSession(session),
      ]),
    ),
    progress: Object.fromEntries(
      Object.entries(state.progress).map(([key, progress]) => [key, cloneProgress(progress)]),
    ),
    bookmarks: state.bookmarks.map(bookmark => ({ ...bookmark })),
    activity: Object.fromEntries(
      Object.entries(state.activity).map(([key, days]) => [key, days.map(day => ({ ...day }))]),
    ),
  }
}

export function applyActiveWordbook(
  state: PersistedLearningStateV1,
  activeWordbookId: WordbookId,
): PersistedLearningStateV1 {
  return {
    ...cloneLearningState(state),
    activeWordbookId,
  }
}

export function applyBookmark(
  state: PersistedLearningStateV1,
  input: SetBookmarkInput,
  changedAt: string,
): PersistedLearningStateV1 {
  const next = cloneLearningState(state)
  const matches = (bookmark: LearningBookmark) => (
    bookmark.word === input.word
  )

  next.bookmarks = next.bookmarks.filter(bookmark => !matches(bookmark))
  if (input.bookmarked) {
    next.bookmarks.push({
      wordbookId: input.wordbookId,
      word: input.word,
      createdAt: input.changedAt ?? changedAt,
    })
  }

  return next
}

export function applyTrainingSession(
  state: PersistedLearningStateV1,
  sessionInput: TrainingSession,
  activityDate: string,
): PersistedLearningStateV1 {
  const next = cloneLearningState(state)
  const key = getTrainingSessionKey(sessionInput.wordbookId, sessionInput.word)
  const previousSession = next.sessions[key]
  const normalized = normalizeTrainingSession(sessionInput)
  const session = previousSession?.completed
    ? { ...normalized, completed: true }
    : normalized
  next.sessions[key] = session

  const progress = next.progress[session.wordbookId]
  const previousWord = progress.words.find(item => item.word === session.word)
  const wasCompleted = previousWord?.completed ?? false
  const completed = wasCompleted || session.completed
  const wordProgress: WordLearningProgress = {
    word: session.word,
    answeredQuestionCount: Math.max(
      previousWord?.answeredQuestionCount ?? 0,
      session.answeredQuestionCount,
    ),
    questionTotal: session.questionTotal,
    completed,
    updatedAt: session.updatedAt,
  }

  progress.words = [
    ...progress.words.filter(item => item.word !== session.word),
    wordProgress,
  ]
  if (!wasCompleted && completed) {
    progress.completedWordCount = Math.min(
      progress.vocabularyTotal,
      progress.completedWordCount + 1,
    )
    next.activity[session.wordbookId] = incrementActivityDay(
      next.activity[session.wordbookId],
      activityDate,
    )
  }

  return next
}

function cloneProgress(progress: LearningProgress): LearningProgress {
  return {
    ...progress,
    words: progress.words.map(word => ({ ...word })),
  }
}

function incrementActivityDay(
  days: LearningActivityDay[],
  activityDate: string,
): LearningActivityDay[] {
  const existing = days.find(day => day.date === activityDate)
  if (!existing) {
    return [
      ...days,
      { date: activityDate, completedWordCount: 1 },
    ].sort((left, right) => left.date.localeCompare(right.date))
  }

  return days.map(day => day.date === activityDate
    ? { ...day, completedWordCount: day.completedWordCount + 1 }
    : day)
}
