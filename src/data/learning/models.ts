import type { GoalPlan } from '@/domain/goal-plan'
import type { BadgeDefinition } from '@/domain/growth-badges'
import type { LearningSingleChoiceQuestion, LearningTrueFalseQuestion } from '@/domain/learning-content'
import type { WordbookId } from '@/domain/wordbooks'
import type { SessionStep } from '@/types/session'

export type LearningExam = 'IELTS' | 'TOEFL'

export interface LearningWordbook {
  id: WordbookId
  exam?: LearningExam
  title: string
  englishTitle: string
  description: string
  coverUrl: string
  /** Untitled small cover; absent in summaries cached before it existed, so fall back to `coverUrl`. */
  thumbnailUrl?: string
  completedWordCount: number
  vocabularyTotal: number
  hasLearningRecord: boolean
  /** When the account last learned in this wordbook; null or absent when never or unknown. */
  lastLearnedAt?: string | null
  /** When the account first learned in this wordbook; null when never, absent when unknown. */
  firstLearnedAt?: string | null
  /** Questions handled in this wordbook over its whole history, counted like the daily count; absent when unknown. */
  totalHandledQuestionCount?: number
  releaseId?: string
  /** Server-confirmed learning purpose of the wordbook; not an official or exam classification. */
  purposeCode?: string
  purposeName?: string
  /** Server content theme of the wordbook; shown with the purpose where the wordbook is introduced (ADR 0045). */
  themeName?: string
  availability?: 'available' | 'revoked'
  /** Free or paid (Client ADR 0043); absent from sources without paid wordbooks, read as free. */
  accessTier?: 'free' | 'paid'
  /** Leading words a paid wordbook opens without an entitlement; null for free wordbooks. */
  trialWordCount?: number | null
  /** `trial` when the account has no entitlement for this paid wordbook; absent on the public catalog. */
  learnable?: 'all' | 'trial'
  /** End of the account's current entitlement chain; null when permanent, free or none. */
  accessExpiresAt?: string | null
}

export interface TrainingSessionAnswer {
  mode: 'choice' | 'revealed'
  choiceId: string | null
  correct: boolean
}

export interface TrainingSession {
  sessionId?: string
  releaseId?: string
  releaseItemId?: string
  wordId?: string
  version?: number
  status?: 'inProgress' | 'completed' | 'superseded' | 'revoked'
  purpose?: 'practice' | 'review'
  wordbookId: WordbookId
  word: string
  questionNumber: number
  questionTotal: number
  answeredQuestionCount: number
  step: SessionStep
  answer: TrainingSessionAnswer | null
  needsReview: boolean
  completed: boolean
  updatedAt: string
  questions?: TrainingSessionQuestion[]
}

/**
 * What the Server says this question would grant now (ADR 0050): base XP for handling it and the
 * extra XP for a first correct answer. Both are zero once the question was counted today. A preview,
 * not a promise: rules or other sessions may change the actual grant.
 */
export interface QuestionXpPreview {
  base: number
  correctBonus: number
  claimedToday: boolean
}

/** Account level from accumulated XP; `nextLevelXp` is null at the highest configured level. */
export interface AccountLevel {
  level: number
  levelStartXp: number
  nextLevelXp: number | null
}

export interface SessionLevelUp {
  from: number
  to: number
}

interface TrainingSessionQuestionState {
  state: 'pending' | 'answeredCorrect' | 'answeredIncorrect' | 'revealed'
  correct: boolean | null
  handledAt: string | null
  deferredAt: string | null
  needsReview: boolean
  selectedAnswer: { selectedOptionId: string } | { value: boolean } | null
  /** Null or absent when the Server did not provide a preview. */
  xpPreview?: QuestionXpPreview | null
}

export type TrainingSessionQuestion
  = | LearningSingleChoiceQuestion & TrainingSessionQuestionState
    | LearningTrueFalseQuestion & TrainingSessionQuestionState

export type TrainingEventInput
  = | { type: 'answer', questionId: string, selectedOptionId: string }
    | { type: 'answer', questionId: string, value: boolean }
    | { type: 'reveal', questionId: string }
    | { type: 'skip', questionId: string }

export interface WordLearningProgress {
  word: string
  answeredQuestionCount: number
  questionTotal: number
  completed: boolean
  updatedAt: string
}

export type { WordCardProgress } from '@/domain/word-card'

export interface LearningProgress {
  wordbookId: WordbookId
  completedWordCount: number
  vocabularyTotal: number
  words: WordLearningProgress[]
}

export interface LearningBookmark {
  /** 收藏上下文：收藏时所在的词本，用于收藏页跳转学习；收藏唯一键是 word */
  wordbookId: WordbookId
  word: string
  createdAt: string
  wordId?: string
  contextAvailable?: boolean
}

export interface LearningActivityDay {
  date: string
  completedWordCount: number
  /** Questions handled that day (ADR 0050); null or absent when unknown. */
  handledQuestionCount?: number | null
  /** Whether that day's goal was reached; null when no goal applied that day, absent when unknown. */
  goalReached?: boolean | null
}

export interface LearningActivitySummary {
  wordbookId: WordbookId
  from: string
  to: string
  completedWordCount: number
  days: LearningActivityDay[]
}

export interface OverallLearningActivitySummary {
  from: string
  to: string
  completedWordCount: number
  days: LearningActivityDay[]
  /** Questions handled over the seven days; null or absent when unknown. */
  handledQuestionCount?: number | null
  /** Days whose goal was reached; null or absent when unknown. */
  goalReachedDayCount?: number | null
}

export interface DailyPracticeGoal {
  date: string
  timezone: string
  goalQuestionCount: number | null
  handledQuestionCount: number
  goalReached: boolean
}

export type GrowthBadgeId = string

export interface LearningGrowthSummary {
  xpTotal: number
  pointsBalance: number
  daily: DailyPracticeGoal
  practiceDays: {
    currentStreak: number
    longestStreak: number
    totalDays: number
    lastCompletedDate: string | null
  }
  badges: Array<{ badgeId: GrowthBadgeId, grantedAt: string }>
  badgeCatalog: BadgeDefinition[]
  /** Null or absent when the Server did not report a level. */
  level?: AccountLevel | null
  /** Distinct words the account has completed in any wordbook (Server ADR 0058); absent when unknown. */
  learnedWordCount?: number
}

/** One wordbook's share of today (Server ADR 0058). */
export interface TodayWordbookSummary {
  wordbookId: WordbookId
  /** Current name from the Server; the wordbook may no longer be in the account's list. */
  name: string
  handledQuestionCount: number
  /** Words first completed in this wordbook today; a per-wordbook fact, never added across wordbooks. */
  completedWordCount: number
  xpGranted: number
  pointsGranted: number
  lastActivityAt: string
}

/** The account's Server calendar day as the Server summarises it; nothing is summed on the client. */
export interface TodaySummary {
  date: string
  handledQuestionCount: number
  xpGranted: number
  pointsGranted: number
  /** Wordbooks practised today, most recently active first. */
  wordbooks: TodayWordbookSummary[]
}

/** Reward the Server granted for one accepted answer or reveal. Amounts are never estimated locally. */
export interface TrainingEventReward {
  goalPlan?: GoalPlan
  eventXpGranted: number
  xpTotal: number
  pointsBalance: number
  goalReachedByEvent: boolean
  daily: DailyPracticeGoal
  /** XP committed for the whole session so far; on the completing event it is the session total. */
  sessionXpGranted: number
  /** Only above zero when this event first completed the word in a practice session. */
  completionPointsGranted: number
  badgesGranted: GrowthBadgeId[]
  /** The Server replayed an earlier accepted request (idempotent retry); nothing new was granted. */
  replayed: boolean
  /** Level after this event; null or absent when the Server did not report one. */
  level?: AccountLevel | null
  /** The level change across this session so far; null when the session crossed no level. */
  sessionLevelUp?: SessionLevelUp | null
}

export interface TrainingEventResult {
  session: TrainingSession
  /** Null when the Server did not confirm this event's reward (fixture, or version-conflict recovery). */
  reward: TrainingEventReward | null
  /** The session was re-read after a version conflict instead of accepting this event. */
  recovered: boolean
}

export interface TrainingSessionKey {
  /** Continue only: read an existing session without creating another round. */
  resumeOnly?: boolean
  resumeSessionId?: string
  wordbookId: WordbookId
  word: string
}

export interface BookmarkFilter {
  wordbookId?: WordbookId
}

export interface SetBookmarkInput extends TrainingSessionKey {
  bookmarked: boolean
  changedAt?: string
}

export interface LearningActivityQuery {
  wordbookId: WordbookId
  from: string
  to: string
}
