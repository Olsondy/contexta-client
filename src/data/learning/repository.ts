import type { GoalPlanPort } from './goal-plan-port'
import type {
  BookmarkFilter,
  DailyPracticeGoal,
  LearningActivityQuery,
  LearningActivitySummary,
  LearningBookmark,
  LearningGrowthSummary,
  LearningProgress,
  LearningWordbook,
  SetBookmarkInput,
  TodaySummary,
  TrainingEventInput,
  TrainingEventResult,
  TrainingSession,
  TrainingSessionKey,
  WordCardProgress,
} from './models'
import type { CardReadingLike, CardReadingRef, SetCardReadingLikeInput } from '@/domain/card-reading-like'
import type { EntitlementRedemption, WordbookEntitlement } from '@/domain/entitlements'
import type { LearningWordTrack } from '@/domain/learning-content'
import type { QuestionReportInput } from '@/domain/question-report'
import type { ResumeEntry, ResumeTarget } from '@/domain/resume'
import type { ShareChallenge, ShareChallengeAnswer, ShareChallengeResult, ShareChallengeTicket } from '@/domain/share-challenge'
import type { StoreOrder, StorePayment, StoreProduct } from '@/domain/store'
import type { LockedWord } from '@/domain/wordbook-access'
import type { WordbookId } from '@/domain/wordbooks'

export interface LearningRepository {
  issueAudioPlayback?: (audioAssetId: string) => Promise<{ url: string, expiresAt: number }>
  goalPlan?: GoalPlanPort
  /** Learnable words only; words the account cannot study yet are listed by `listLockedWords`. */
  listWordTracks: (wordbookId?: WordbookId) => Promise<LearningWordTrack[]>
  /** The complete card of a word listed with `detail: 'pending'`; absent on sources that list complete cards. */
  loadWordTrack?: (key: TrainingSessionKey) => Promise<LearningWordTrack>
  /** Locked words found by the last `listWordTracks` of the same wordbooks (Client ADR 0043). */
  listLockedWords?: (wordbookId?: WordbookId) => LockedWord[]
  listWordbooks: () => Promise<LearningWordbook[]>
  getActiveWordbookId: () => Promise<WordbookId | null>
  setActiveWordbook: (wordbookId: WordbookId) => Promise<void>
  getTrainingSession: (key: TrainingSessionKey) => Promise<TrainingSession>
  getWordCardProgress?: (key: TrainingSessionKey) => Promise<WordCardProgress>
  saveTrainingSession: (session: TrainingSession) => Promise<TrainingSession>
  submitTrainingEvent?: (session: TrainingSession, event: TrainingEventInput) => Promise<TrainingEventResult>
  getProgress: (wordbookId: WordbookId) => Promise<LearningProgress>
  listBookmarks: (filter?: BookmarkFilter) => Promise<LearningBookmark[]>
  setBookmark: (input: SetBookmarkInput) => Promise<LearningBookmark[]>
  getActivity: (query: LearningActivityQuery) => Promise<LearningActivitySummary>
  getOverallActivity?: (range: Pick<LearningActivityQuery, 'from' | 'to'>) => Promise<{
    from: string
    to: string
    completedWordCount: number
    days: Array<{ date: string, completedWordCount: number }>
  }>
  /** The unfinished question group to continue in a wordbook; null when there is none. */
  getResumeTarget?: (wordbookId: WordbookId) => Promise<ResumeTarget | null>
  /** Every unfinished question group of a wordbook for the progress drawer, newest first (ADR 0042). */
  listResumeEntries?: (wordbookId: WordbookId) => Promise<ResumeEntry[]>
  /** Today's rewards and per-wordbook practice; absent on sources that cannot summarise the day. */
  getTodaySummary?: () => Promise<TodaySummary>
  /** Wordbooks whose every word is completed, as the Server counts them; null when unknown. */
  getCompletedWordbookCount?: () => Promise<number | null>
  getGrowthSummary: () => Promise<LearningGrowthSummary>
  setDailyGoal: (goalQuestionCount: number | null) => Promise<DailyPracticeGoal>
  /**
   * Reports a problem with one question of the learner's own session (Client ADR 0035). Resolves for a
   * new or an already-open report; throws `QuestionReportLimitError` at the daily limit.
   */
  reportQuestionProblem?: (input: QuestionReportInput) => Promise<void>
  /**
   * Likes of a word card's reading (Client ADR 0037). Both throw `CardReadingLikeUnavailableError`
   * when the reading cannot be liked from this card any more.
   */
  getCardReadingLike?: (reading: CardReadingRef) => Promise<CardReadingLike>
  setCardReadingLike?: (input: SetCardReadingLikeInput) => Promise<CardReadingLike>
  /**
   * A share token for one question of the learner's own session (Client ADR 0044 §4); the same
   * account and question always get the same token.
   */
  issueShareChallenge?: (input: { sessionId: string, questionId: string }) => Promise<ShareChallengeTicket>
  /** Throws `ShareChallengeNotFoundError` for a token the Server does not know. */
  getShareChallenge?: (token: string) => Promise<ShareChallenge>
  /**
   * Throws `OwnShareChallengeError` for the sharer's own question and `ShareChallengeUnavailableError`
   * once the question left the current release.
   */
  answerShareChallenge?: (input: { token: string, answer: ShareChallengeAnswer, idempotencyKey: string }) => Promise<ShareChallengeResult>
  /** Current and queued wordbook entitlements of the account (Client ADR 0043 §3). */
  listEntitlements?: () => Promise<WordbookEntitlement[]>
  /** Throws `RedemptionError` for an invalid, expired, already owned or rate-limited code. */
  redeemEntitlementCode?: (input: { code: string, idempotencyKey: string }) => Promise<EntitlementRedemption>
  /** Memberships and, with a wordbook, its buyout, as the Server prices them now (Client ADR 0043 §3). */
  listStoreProducts?: (wordbookId?: WordbookId | null) => Promise<StoreProduct[]>
  /**
   * Signs a WeChat virtual payment for one product; `loginCode` comes from a fresh `wx.login`. Throws
   * `StoreError` when the product cannot be ordered now.
   */
  createStoreOrder?: (input: { productId: string, wordbookId?: WordbookId | null, loginCode: string, idempotencyKey: string }) => Promise<StorePayment>
  /** Only a `granted` order means the entitlement is open. */
  getStoreOrder?: (orderId: string) => Promise<StoreOrder>
}
