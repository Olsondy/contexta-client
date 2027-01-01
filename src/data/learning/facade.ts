import type {
  LearningActivityQuery,
  LearningActivitySummary,
  LearningBookmark,
  LearningGrowthSummary,
  LearningProgress,
  LearningWordbook,
  OverallLearningActivitySummary,
  TodaySummary,
  TrainingEventResult,
  TrainingEventReward,
  TrainingSession,
  TrainingSessionKey,
  WordCardProgress,
} from './models'
import type { LearningRepository } from './repository'
import type { CardReadingLike, CardReadingRef, SetCardReadingLikeInput } from '@/domain/card-reading-like'
import type { EntitlementRedemption, WordbookEntitlement } from '@/domain/entitlements'
import type { GoalAnswers, GoalPlan, GoalTargets, PracticeClock, PracticeHeartbeat } from '@/domain/goal-plan'
import type { LearningQuestionV1, LearningWordTrack } from '@/domain/learning-content'
import type { QuestionReportInput } from '@/domain/question-report'
import type { ResumeEntry, ResumeTarget } from '@/domain/resume'
import type { ShareChallenge, ShareChallengeAnswer, ShareChallengeResult, ShareChallengeTicket } from '@/domain/share-challenge'
import type { StoreOrder, StorePayment, StoreProduct } from '@/domain/store'
import type { LockedWord } from '@/domain/wordbook-access'
import type { WordbookId } from '@/domain/wordbooks'
import { accountRuntimeConfig } from '@/config/account-runtime'
import { CardReadingLikeUnavailableError } from '@/domain/card-reading-like'
import { cloneGoalPlan } from '@/domain/goal-plan'
import { cloneLearningQuestion, cloneLearningWordTrack, getTrackQuestions, reuseReadCards } from '@/domain/learning-content'
import { viewSessionQuestion } from '@/domain/session-navigation'
import { createFixtureLearningRepository } from './fixture-repository'
import {
  createMemoryLearningPersistence,
  createUniLearningPersistence,
  readLegacyActiveWordbookPreference,
  type SyncKeyValueStorage,
} from './persistence'
import { formatLocalDate } from './state'

export interface LearningDataSnapshot {
  goalPlan?: GoalPlan | null
  goalPlanReady?: boolean
  ready: boolean
  wordbooksReady: boolean
  progressReady: boolean
  bookmarksReady: boolean
  growthReady: boolean
  wordTracks: LearningWordTrack[]
  /** Words of trial-only paid wordbooks the account cannot study yet (Client ADR 0043). */
  lockedWords: LockedWord[]
  wordbooks: LearningWordbook[]
  activeWordbookId: WordbookId | null
  progress: LearningProgress | null
  bookmarks: LearningBookmark[]
  activity: LearningActivitySummary | null
  session: TrainingSession | null
  overallActivity: OverallLearningActivitySummary | null
  growth: LearningGrowthSummary | null
}

export interface LearningDataBootstrapOptions {
  activityRange?: Pick<LearningActivityQuery, 'from' | 'to'>
}

export interface AnswerSessionInput {
  choiceId?: string
  value?: boolean
}

/** An accepted answer or reveal: the updated session and the reward the Server confirmed for it. */
export interface TrainingSessionEventOutcome {
  session: TrainingSession
  /** Null when no reward was confirmed for this event; the page must not show reward feedback. */
  reward: TrainingEventReward | null
}

export interface ReplaceLearningRepositoryOptions {
  refresh?: boolean
}

export interface LearningDataFacade {
  issueAudioPlayback: (audioAssetId: string) => Promise<{ url: string, expiresAt: number }>
  loadGoalPlan: () => Promise<LearningDataSnapshot>
  submitGoalAnswers: (answers: GoalAnswers) => Promise<LearningDataSnapshot>
  updateGoalPlan: (targets: GoalTargets, enabled: boolean) => Promise<LearningDataSnapshot>
  reportPracticeHeartbeat: (body: PracticeHeartbeat, key: string) => Promise<PracticeClock>
  getSnapshot: () => LearningDataSnapshot
  subscribe: (listener: (snapshot: LearningDataSnapshot) => void) => () => void
  clear: () => void
  loadWordbooks: () => Promise<LearningDataSnapshot>
  loadLearning: (wordbookId?: WordbookId) => Promise<LearningDataSnapshot>
  loadBookmarks: () => Promise<LearningDataSnapshot>
  loadProgress: () => Promise<LearningDataSnapshot>
  loadGrowth: () => Promise<LearningDataSnapshot>
  refreshGrowth: () => Promise<LearningDataSnapshot>
  bootstrap: (options?: LearningDataBootstrapOptions) => Promise<LearningDataSnapshot>
  /** Reads the cards the word list left pending. Each outcome shows on its own track, so nothing is thrown. */
  loadWordDetails: (keys: readonly TrainingSessionKey[]) => Promise<void>
  getWordTrack: (key: Partial<TrainingSessionKey>) => LearningWordTrack | null
  getWordCardProgress: (key: TrainingSessionKey) => Promise<WordCardProgress | null>
  setActiveWordbook: (wordbookId: WordbookId) => Promise<LearningDataSnapshot>
  toggleBookmark: (key: TrainingSessionKey) => Promise<LearningDataSnapshot>
  startSession: (key: TrainingSessionKey) => Promise<TrainingSession>
  answerSession: (input: AnswerSessionInput) => Promise<TrainingSessionEventOutcome>
  revealSessionAnswer: () => Promise<TrainingSessionEventOutcome>
  advanceSession: () => Promise<TrainingSession>
  viewSessionQuestion: (position: number) => TrainingSession
  completeSession: () => Promise<TrainingSession>
  refreshStats: (query?: LearningActivityQuery) => Promise<LearningActivitySummary | null>
  getOverallActivity: (
    range?: Pick<LearningActivityQuery, 'from' | 'to'>,
  ) => Promise<OverallLearningActivitySummary>
  /** Today's rewards and per-wordbook practice; null when the source cannot summarise the day. */
  getTodaySummary: () => Promise<TodaySummary | null>
  /** Wordbooks the Server counts as fully completed; null when unknown. */
  getCompletedWordbookCount: () => Promise<number | null>
  /** Where to continue an unfinished question group in a wordbook; null when there is none. */
  getResumeTarget: (wordbookId: WordbookId) => Promise<ResumeTarget | null>
  /** Unfinished question groups of a wordbook, newest first; empty when the source cannot tell. */
  listResumeEntries: (wordbookId: WordbookId) => Promise<ResumeEntry[]>
  setDailyGoal: (goalQuestionCount: number | null) => Promise<LearningDataSnapshot>
  /** Client ADR 0035; see `LearningRepository.reportQuestionProblem`. */
  reportQuestionProblem: (input: QuestionReportInput) => Promise<void>
  /** Client ADR 0044 §4–5; see the share challenge methods of `LearningRepository`. */
  issueShareChallenge: (input: { sessionId: string, questionId: string }) => Promise<ShareChallengeTicket>
  getShareChallenge: (token: string) => Promise<ShareChallenge>
  answerShareChallenge: (input: { token: string, answer: ShareChallengeAnswer, idempotencyKey: string }) => Promise<ShareChallengeResult>
  /** Client ADR 0043; see `LearningRepository.listEntitlements`. */
  listEntitlements: () => Promise<WordbookEntitlement[]>
  /** Client ADR 0043; see `LearningRepository.redeemEntitlementCode`. */
  redeemEntitlementCode: (input: { code: string, idempotencyKey: string }) => Promise<EntitlementRedemption>
  /** Client ADR 0043 §3; see `LearningRepository.listStoreProducts` and its order methods. */
  listStoreProducts: (wordbookId?: WordbookId | null) => Promise<StoreProduct[]>
  createStoreOrder: (input: { productId: string, wordbookId?: WordbookId | null, loginCode: string, idempotencyKey: string }) => Promise<StorePayment>
  getStoreOrder: (orderId: string) => Promise<StoreOrder>
  /** Client ADR 0037; see `LearningRepository.getCardReadingLike`. */
  getCardReadingLike: (reading: CardReadingRef) => Promise<CardReadingLike>
  setCardReadingLike: (input: SetCardReadingLikeInput) => Promise<CardReadingLike>
  replaceRepository: (
    repository: LearningRepository,
    options?: ReplaceLearningRepositoryOptions,
  ) => Promise<LearningDataSnapshot>
}

export interface CreateLearningDataFacadeOptions {
  repository: LearningRepository
  now?: () => Date
}

export function createLearningDataFacade(
  options: CreateLearningDataFacadeOptions,
): LearningDataFacade {
  let repository = options.repository
  const now = options.now ?? (() => new Date())
  let activityRange = getDefaultActivityRange(now())
  let snapshot = createEmptySnapshot()
  let generation = 0
  let bookmarkRevision = 0
  const listeners = new Set<(value: LearningDataSnapshot) => void>()
  const pending = new Map<string, Promise<LearningDataSnapshot>>()

  function publish() {
    listeners.forEach(listener => listener(cloneSnapshot(snapshot)))
    return cloneSnapshot(snapshot)
  }

  function loadResource(key: string, operation: (source: LearningRepository, check: () => void) => Promise<void>) {
    const existing = pending.get(key)
    if (existing)
      return existing
    const source = repository
    const version = generation
    const check = () => {
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
    }
    const promise = operation(source, check).then(publish).catch((error) => {
      if (version === generation && typeof error === 'object' && error !== null && 'code' in error && error.code === 'RELEASE_REVOKED') {
        snapshot = { ...snapshot, wordTracks: [], lockedWords: [], ready: false, bookmarksReady: false, session: null }
        publish()
      }
      throw error
    }).finally(() => {
      if (pending.get(key) === promise)
        pending.delete(key)
    })
    pending.set(key, promise)
    return promise
  }

  function loadWordbooks() {
    return loadResource('wordbooks', async (source, check) => {
      const [wordbooks, activeWordbookId] = await Promise.all([source.listWordbooks(), source.getActiveWordbookId()])
      check()
      const changed = snapshot.activeWordbookId !== activeWordbookId
      snapshot = { ...snapshot, wordbooks, activeWordbookId, wordbooksReady: true, ...(changed ? { ready: false, progressReady: false, wordTracks: [], lockedWords: [], progress: null } : {}) }
    })
  }

  function loadProgress() {
    return loadResource('progress', async (source, check) => {
      await loadWordbooks()
      check()
      const progress = snapshot.activeWordbookId ? await source.getProgress(snapshot.activeWordbookId) : null
      check()
      snapshot = { ...snapshot, progress, progressReady: true }
    })
  }

  function loadLearning(wordbookId?: WordbookId) {
    return loadResource(`learning:${wordbookId ?? 'active'}`, async (source, check) => {
      await loadProgress()
      check()
      const target = wordbookId ?? snapshot.activeWordbookId
      const [wordTracks] = await Promise.all([
        target ? source.listWordTracks(target) : Promise.resolve([]),
        // Bookmark failures must not hide otherwise available learning content.
        loadBookmarkState().catch(() => {}),
      ])
      check()
      const lockedWords = target ? source.listLockedWords?.(target) ?? [] : []
      snapshot = {
        ...snapshot,
        wordTracks: [...snapshot.wordTracks.filter(track => track.wordbookId !== target), ...reuseReadCards(wordTracks, snapshot.wordTracks)],
        lockedWords: [...snapshot.lockedWords.filter(word => word.wordbookId !== target), ...lockedWords],
        ready: snapshot.ready || target === snapshot.activeWordbookId,
      }
    })
  }

  function loadBookmarkState() {
    return loadResource('bookmark-state', async (source, check) => {
      const revision = bookmarkRevision
      const bookmarks = await source.listBookmarks()
      check()
      if (revision === bookmarkRevision)
        snapshot = { ...snapshot, bookmarks, bookmarksReady: true }
    })
  }

  function loadBookmarks() {
    return loadResource('bookmarks', async (source, check) => {
      await loadWordbooks()
      check()
      const [, wordTracks] = await Promise.all([loadBookmarkState(), source.listWordTracks()])
      check()
      snapshot = { ...snapshot, wordTracks: reuseReadCards(wordTracks, snapshot.wordTracks), lockedWords: source.listLockedWords?.() ?? [] }
    })
  }

  function updateTracks(match: (track: LearningWordTrack) => boolean, change: (track: LearningWordTrack) => LearningWordTrack) {
    snapshot = { ...snapshot, wordTracks: snapshot.wordTracks.map(track => match(track) ? change(track) : track) }
  }

  // Each replaced Release refreshes its list once, so a list that has not caught up cannot loop.
  const replacedReleases = new Set<string>()

  function loadWordDetail(key: TrainingSessionKey) {
    return loadResource(`detail:${key.wordbookId}:${key.word}`, async (source, check) => {
      const track = snapshot.wordTracks.find(item => item.wordbookId === key.wordbookId && item.word === key.word)
      if (!source.loadWordTrack || !track?.detail || track.availability === 'revoked')
        return
      const sameCard = (item: LearningWordTrack) => item.releaseId === track.releaseId && item.releaseItemId === track.releaseItemId
      if (track.detail === 'failed') {
        updateTracks(sameCard, item => ({ ...item, detail: 'pending' }))
        publish()
      }
      try {
        const card = await source.loadWordTrack({ wordbookId: key.wordbookId, word: key.word })
        check()
        // The source may already hold a newer Release, whose list is then on its way here.
        if (sameCard(card))
          updateTracks(sameCard, () => card)
      }
      catch (error) {
        check()
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
        if (code === 'RELEASE_REVOKED') {
          // The list already holds the base meaning, which is all revoked content may show (ADR 0029).
          updateTracks(item => item.releaseId === track.releaseId, item => ({ ...item, detail: undefined, availability: 'revoked' }))
          return
        }
        if (code === 'WORDBOOK_ACCESS_REQUIRED') {
          snapshot = {
            ...snapshot,
            wordTracks: snapshot.wordTracks.filter(item => !sameCard(item)),
            lockedWords: [
              ...snapshot.lockedWords.filter(word => word.wordbookId !== key.wordbookId),
              ...source.listLockedWords?.(key.wordbookId) ?? [],
            ],
          }
          return
        }
        updateTracks(sameCard, item => ({ ...item, detail: 'failed' }))
        // A newer Release replaced the listed words: read its list, whose cards are pending again.
        if (code === 'CONTENT_UPDATED' && !replacedReleases.has(track.releaseId)) {
          replacedReleases.add(track.releaseId)
          loadLearning(key.wordbookId).catch(() => {})
        }
      }
    })
  }

  async function loadWordDetails(keys: readonly TrainingSessionKey[]) {
    // Only an account switch rejects here, and the next account loads its own words.
    await Promise.all(keys.map(key => loadWordDetail(key).catch(() => {})))
  }

  // Serialize this capability so a delayed read cannot overwrite a newer edit or time report.
  let goalQueue: Promise<unknown> = Promise.resolve()
  let goalEventRevision = 0
  function withGoalSource<T>(operation: (source: LearningRepository) => Promise<T>): Promise<T> {
    const source = repository
    const version = generation
    const result = goalQueue.catch(() => {}).then(async () => {
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      const value = await operation(source)
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      return value
    })
    goalQueue = result.catch(() => {})
    return result
  }

  function loadGoalPlan() {
    return loadResource('goal-plan', async (_source, check) => {
      const revision = goalEventRevision
      const plan = await withGoalSource(source => source.goalPlan ? source.goalPlan.read() : Promise.resolve(null))
      check()
      if (revision === goalEventRevision)
        snapshot = { ...snapshot, goalPlan: plan, goalPlanReady: true }
    })
  }

  async function changeGoal(operation: (port: NonNullable<LearningRepository['goalPlan']>) => Promise<GoalPlan>) {
    const revision = goalEventRevision
    const version = generation
    const plan = await withGoalSource((source) => {
      if (!source.goalPlan)
        throw new Error('当前暂不支持此目标设置。')
      return operation(source.goalPlan)
    })
    if (version !== generation)
      throw new Error('账户已切换，请重新加载。')
    if (revision === goalEventRevision)
      snapshot = { ...snapshot, goalPlan: plan, goalPlanReady: true }
    else
      await loadGoalPlan()
    return publish()
  }

  function loadGrowth() {
    return loadResource('growth', async (source, check) => {
      const growth = await source.getGrowthSummary()
      check()
      snapshot = { ...snapshot, growth, growthReady: true }
    })
  }

  /** A growth read sent after now: one already in flight may predate the event just accepted. */
  async function refreshGrowth() {
    const version = generation
    const inFlight = pending.get('growth')
    if (inFlight)
      await inFlight.catch(() => {})
    if (version !== generation)
      return cloneSnapshot(snapshot)
    return loadGrowth()
  }

  /**
   * Adopts an event result. A confirmed reward also refreshes the cached account totals; after a
   * version-conflict recovery no grant is known, so the totals are re-read from the Server instead.
   * A completing event also re-reads them, in the background, for the completion summary.
   */
  async function acceptEventResult(result: TrainingEventResult): Promise<TrainingEventReward | null> {
    snapshot.session = result.session
    const { reward } = result
    if (reward?.goalPlan) {
      goalEventRevision++
      snapshot = { ...snapshot, goalPlan: cloneGoalPlan(reward.goalPlan), goalPlanReady: true }
    }
    if (reward && snapshot.growth) {
      snapshot = {
        ...snapshot,
        growth: {
          ...snapshot.growth,
          xpTotal: reward.xpTotal,
          pointsBalance: reward.pointsBalance,
          daily: { ...reward.daily },
          // A reward without a level keeps the last known one rather than forgetting it.
          level: reward.level ? { ...reward.level } : snapshot.growth.level,
        },
      }
    }
    if (result.recovered && snapshot.growth) {
      try {
        await refreshGrowth()
      }
      catch {
        // The answer is already saved; stale totals only wait for the next growth read.
      }
    }
    else if (result.session.completed || (reward && !reward.replayed && reward.badgesGranted.length > 0)) {
      // Mid-session awards also need confirmed dates. A background read never delays feedback.
      refreshGrowth().catch(() => {})
    }
    return reward
  }

  function clear() {
    generation++
    goalQueue = Promise.resolve()
    pending.clear()
    snapshot = createEmptySnapshot()
    publish()
  }

  async function runSessionOperation<T>(
    key: TrainingSessionKey,
    operation: () => Promise<T>,
  ): Promise<T> {
    const version = generation
    try {
      const result = await operation()
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      return result
    }
    catch (error) {
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'RELEASE_REVOKED') {
        snapshot.wordTracks = snapshot.wordTracks.map(track => (
          track.wordbookId === key.wordbookId && track.word === key.word
            ? { ...track, availability: 'revoked' }
            : track
        ))
        snapshot.session = null
      }
      else if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'CONTENT_UPDATED') {
        snapshot.session = null
      }
      throw error
    }
  }

  async function bootstrap(
    bootstrapOptions: LearningDataBootstrapOptions = {},
  ): Promise<LearningDataSnapshot> {
    activityRange = bootstrapOptions.activityRange ?? activityRange
    const [wordTracks, wordbooks, activeWordbookId, bookmarks] = await Promise.all([
      repository.listWordTracks(),
      repository.listWordbooks(),
      repository.getActiveWordbookId(),
      repository.listBookmarks(),
    ])

    const [progress, activity] = activeWordbookId
      ? await Promise.all([
        repository.getProgress(activeWordbookId),
        repository.getActivity({ wordbookId: activeWordbookId, ...activityRange }),
      ])
      : [null, null]

    snapshot = {
      ...snapshot,
      ready: true,
      wordbooksReady: true,
      progressReady: true,
      bookmarksReady: true,
      wordTracks,
      lockedWords: repository.listLockedWords?.() ?? [],
      wordbooks,
      activeWordbookId,
      progress,
      bookmarks,
      activity,
    }
    return publish()
  }

  async function completeCurrentSession(): Promise<TrainingSession> {
    const session = requireCurrentSession(snapshot.session)
    snapshot.session = await repository.saveTrainingSession({
      ...session,
      answeredQuestionCount: session.questionTotal,
      completed: true,
      updatedAt: now().toISOString(),
    })
    snapshot.progress = await repository.getProgress(session.wordbookId)
    snapshot.activity = await repository.getActivity({
      wordbookId: session.wordbookId,
      ...activityRange,
    })
    snapshot.wordbooks = await repository.listWordbooks()
    return cloneSession(snapshot.session)
  }

  return {
    async issueAudioPlayback(audioAssetId) {
      const version = generation
      const source = repository
      if (!source.issueAudioPlayback)
        throw new Error('Audio playback is unavailable.')
      let result: { url: string, expiresAt: number }
      try {
        result = await source.issueAudioPlayback(audioAssetId)
      }
      catch (error) {
        if (version === generation && typeof error === 'object' && error !== null && 'code' in error && error.code === 'RELEASE_REVOKED') {
          snapshot = { ...snapshot, wordTracks: [], lockedWords: [], ready: false, bookmarksReady: false, session: null }
          publish()
        }
        throw error
      }
      if (version !== generation)
        throw new Error('Account changed.')
      return result
    },
    loadGoalPlan,
    submitGoalAnswers: answers => changeGoal(port => port.submitAnswers(answers)),
    updateGoalPlan: (targets, enabled) => changeGoal(port => port.update(targets, enabled)),
    async reportPracticeHeartbeat(body, key) {
      let clock: PracticeClock | undefined
      await changeGoal(async (port) => {
        const result = await port.heartbeat(body, key)
        clock = result.clock
        return result.plan
      })
      return clock!
    },
    getSnapshot: () => cloneSnapshot(snapshot),
    bootstrap,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    clear,
    loadWordbooks,
    loadLearning,
    loadBookmarks,
    loadProgress,
    loadGrowth,
    refreshGrowth,
    loadWordDetails,

    getWordTrack(key) {
      const exact = snapshot.wordTracks.find(track => (
        (!key.wordbookId || track.wordbookId === key.wordbookId)
        && (!key.word || track.word === key.word)
      ))
      const track = exact
      return track ? cloneLearningWordTrack(track) : null
    },

    async setActiveWordbook(wordbookId) {
      const version = generation
      await repository.setActiveWordbook(wordbookId)
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      snapshot.activeWordbookId = wordbookId
      snapshot = { ...snapshot, ready: false, progressReady: false, wordTracks: [], lockedWords: [], progress: null }
      return publish()
    },

    async toggleBookmark(key) {
      const version = generation
      const source = repository
      const bookmarks = await source.listBookmarks()
      const bookmarked = bookmarks.some(bookmark => (
        bookmark.word === key.word
      ))
      const nextBookmarks = await source.setBookmark({
        ...key,
        bookmarked: !bookmarked,
        changedAt: now().toISOString(),
      })
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      bookmarkRevision++
      snapshot.bookmarks = nextBookmarks
      snapshot.bookmarksReady = true
      return publish()
    },

    async startSession(key) {
      snapshot.session = await runSessionOperation(key, () => repository.getTrainingSession(key))
      publish()
      return cloneSession(snapshot.session)
    },

    async answerSession(input) {
      const version = generation
      const session = requireCurrentSession(snapshot.session)
      if (session.questions?.some(question => question.position === session.questionNumber && question.state !== 'pending')) {
        snapshot.session = viewSessionQuestion(session, session.questionNumber)
        publish()
        return { session: cloneSession(snapshot.session), reward: null }
      }
      const question = requireCurrentQuestion(session, snapshot.wordTracks)
      const event = question.questionType === 'true-false.v1'
        ? { type: 'answer' as const, questionId: question.questionId, value: requireBooleanAnswer(input.value) }
        : { type: 'answer' as const, questionId: question.questionId, selectedOptionId: requireChoiceId(input.choiceId) }
      let reward: TrainingEventReward | null = null
      if (repository.submitTrainingEvent) {
        reward = await acceptEventResult(await runSessionOperation(session, () => repository.submitTrainingEvent!(session, event)))
      }
      else {
        const answerCorrect = question.questionType === 'true-false.v1'
          ? question.solution.answer.value === event.value
          : question.solution.answer.optionId === event.selectedOptionId
        snapshot.session = await repository.saveTrainingSession({
          ...session,
          answeredQuestionCount: Math.max(session.answeredQuestionCount, session.questionNumber),
          step: 'feedback',
          answer: {
            mode: 'choice',
            choiceId: question.questionType === 'true-false.v1' ? String(event.value) : event.selectedOptionId ?? null,
            correct: answerCorrect,
          },
          needsReview: session.needsReview || !answerCorrect,
          updatedAt: now().toISOString(),
        })
      }
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      // A failed summary read must not turn an accepted answer into a failed submission.
      const progress = await repository.getProgress(session.wordbookId).catch(() => null)
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      if (progress)
        snapshot.progress = progress
      publish()
      return { session: cloneSession(requireCurrentSession(snapshot.session)), reward }
    },

    async revealSessionAnswer() {
      const version = generation
      const session = requireCurrentSession(snapshot.session)
      if (session.questions?.some(question => question.position === session.questionNumber && question.state !== 'pending')) {
        snapshot.session = viewSessionQuestion(session, session.questionNumber)
        publish()
        return { session: cloneSession(snapshot.session), reward: null }
      }
      const question = requireCurrentQuestion(session, snapshot.wordTracks)
      let reward: TrainingEventReward | null = null
      if (repository.submitTrainingEvent) {
        reward = await acceptEventResult(await runSessionOperation(session, () => repository.submitTrainingEvent!(session, { type: 'reveal', questionId: question.questionId })))
      }
      else {
        snapshot.session = await repository.saveTrainingSession({
          ...session,
          answeredQuestionCount: Math.max(session.answeredQuestionCount, session.questionNumber),
          step: 'feedback',
          answer: { mode: 'revealed', choiceId: null, correct: false },
          needsReview: true,
          updatedAt: now().toISOString(),
        })
      }
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      // A failed summary read must not turn an accepted answer into a failed submission.
      const progress = await repository.getProgress(session.wordbookId).catch(() => null)
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      if (progress)
        snapshot.progress = progress
      publish()
      return { session: cloneSession(requireCurrentSession(snapshot.session)), reward }
    },

    viewSessionQuestion(position) {
      snapshot.session = viewSessionQuestion(requireCurrentSession(snapshot.session), position)
      return cloneSession(snapshot.session)
    },

    async advanceSession() {
      let session = requireCurrentSession(snapshot.session)
      const skippedCurrentQuestion = session.answer === null
      if (skippedCurrentQuestion) {
        const question = requireCurrentQuestion(session, snapshot.wordTracks)
        if (repository.submitTrainingEvent) {
          // A skip is not handled work: it grants nothing and never shows reward feedback.
          const result = await runSessionOperation(session, () => repository.submitTrainingEvent!(session, {
            type: 'skip',
            questionId: question.questionId,
          }))
          // The repository's resume target may be the same first deferred question on every
          // response. Advance from the position the learner actually skipped instead.
          session = viewSessionQuestion(result.session, session.questionNumber)
          snapshot.session = session
        }
      }

      if (repository.submitTrainingEvent) {
        const nextQuestion = session.questions?.find(question => question.position === session.questionNumber + 1)
        if (nextQuestion) {
          snapshot.session = viewSessionQuestion(session, nextQuestion.position)
          publish()
          return cloneSession(snapshot.session)
        }
        if (session.completed)
          return cloneSession(session)
        const questions = session.questions ?? []
        const nextPending = [
          ...questions.slice(session.questionNumber),
          ...questions.slice(0, Math.max(0, session.questionNumber - 1)),
        ].find(question => question.state === 'pending')
        if (nextPending) {
          snapshot.session = viewSessionQuestion(session, nextPending.position)
        }
        publish()
        return cloneSession(snapshot.session ?? session)
      }

      if (session.questionNumber >= session.questionTotal) {
        if (skippedCurrentQuestion) {
          snapshot.session = await repository.saveTrainingSession({
            ...session,
            questionNumber: 1,
            step: 'question',
            answer: null,
            needsReview: session.needsReview,
            completed: false,
            updatedAt: now().toISOString(),
          })
          publish()
          return cloneSession(snapshot.session)
        }
        return completeCurrentSession()
      }

      snapshot.session = await repository.saveTrainingSession({
        ...session,
        questionNumber: session.questionNumber + 1,
        step: 'question',
        answer: null,
        needsReview: session.needsReview,
        updatedAt: now().toISOString(),
      })
      publish()
      return cloneSession(snapshot.session)
    },

    completeSession: completeCurrentSession,

    async refreshStats(query) {
      const wordbookId = query?.wordbookId ?? snapshot.activeWordbookId
      if (!wordbookId) {
        snapshot.activity = null
        return null
      }

      if (query)
        activityRange = { from: query.from, to: query.to }
      snapshot.activity = await repository.getActivity({ wordbookId, ...activityRange })
      return cloneActivity(snapshot.activity)
    },

    async getTodaySummary() {
      const version = generation
      const summary = await repository.getTodaySummary?.() ?? null
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      return summary
    },

    async getCompletedWordbookCount() {
      const version = generation
      const count = await repository.getCompletedWordbookCount?.() ?? null
      return version === generation ? count : null
    },

    async getResumeTarget(wordbookId) {
      const version = generation
      const target = await repository.getResumeTarget?.(wordbookId) ?? null
      // A reply for an account that has since been switched away must not be offered.
      return version === generation ? target : null
    },

    async listResumeEntries(wordbookId) {
      const version = generation
      const entries = await repository.listResumeEntries?.(wordbookId) ?? []
      return version === generation ? entries : []
    },

    async getWordCardProgress(key) {
      const version = generation
      const progress = await repository.getWordCardProgress?.(key) ?? null
      return version === generation ? progress : null
    },

    async getOverallActivity(range) {
      const version = generation
      const source = repository
      function commit(value: OverallLearningActivitySummary) {
        if (version !== generation)
          throw new Error('账户已切换，请重新加载。')
        snapshot.overallActivity = value
        publish()
        return { ...value, days: value.days.map(day => ({ ...day })) }
      }
      if (range)
        activityRange = { ...range }

      if (source.getOverallActivity)
        return commit(await source.getOverallActivity(activityRange))

      const wordbooks = snapshot.wordbooks.length > 0
        ? snapshot.wordbooks
        : await source.listWordbooks()
      const activities = await Promise.all(wordbooks.map(wordbook => (
        source.getActivity({ wordbookId: wordbook.id, ...activityRange })
      )))
      const completedByDate = new Map<string, number>()

      activities.forEach((activity) => {
        activity.days.forEach((day) => {
          completedByDate.set(
            day.date,
            (completedByDate.get(day.date) ?? 0) + day.completedWordCount,
          )
        })
      })

      return commit({
        ...activityRange,
        completedWordCount: activities.reduce(
          (total, activity) => total + activity.completedWordCount,
          0,
        ),
        days: Array.from(completedByDate, ([date, completedWordCount]) => ({
          date,
          completedWordCount,
        })).sort((left, right) => left.date.localeCompare(right.date)),
      })
    },

    async setDailyGoal(goalQuestionCount) {
      if (!snapshot.growth)
        throw new Error('请先载入成长记录。')
      const source = repository
      const version = generation
      const daily = await source.setDailyGoal(goalQuestionCount)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      snapshot = {
        ...snapshot,
        growth: { ...snapshot.growth, daily },
        growthReady: true,
      }
      return publish()
    },

    async reportQuestionProblem(input) {
      const version = generation
      const report = repository.reportQuestionProblem
      if (!report)
        throw new Error('当前无法提交反馈。')
      await report(input)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
    },

    async issueShareChallenge(input) {
      const issue = repository.issueShareChallenge
      if (!issue)
        throw new Error('当前无法分享这道题。')
      return issue(input)
    },

    async getShareChallenge(token) {
      const version = generation
      const read = repository.getShareChallenge
      if (!read)
        throw new Error('当前无法打开这道题。')
      const challenge = await read(token)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return challenge
    },

    async answerShareChallenge(input) {
      const version = generation
      const answer = repository.answerShareChallenge
      if (!answer)
        throw new Error('当前无法提交答案。')
      const result = await answer(input)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return result
    },

    async listEntitlements() {
      const version = generation
      const list = repository.listEntitlements
      if (!list)
        return []
      const entitlements = await list()
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return entitlements
    },

    async redeemEntitlementCode(input) {
      const version = generation
      const redeem = repository.redeemEntitlementCode
      if (!redeem)
        throw new Error('当前无法兑换。')
      const redemption = await redeem(input)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return redemption
    },

    async listStoreProducts(wordbookId) {
      const version = generation
      const list = repository.listStoreProducts
      if (!list)
        return []
      const products = await list(wordbookId)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return products
    },

    async createStoreOrder(input) {
      const version = generation
      const create = repository.createStoreOrder
      if (!create)
        throw new Error('当前无法购买。')
      const payment = await create(input)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return payment
    },

    async getStoreOrder(orderId) {
      const version = generation
      const read = repository.getStoreOrder
      if (!read)
        throw new Error('当前无法查询订单。')
      const order = await read(orderId)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return order
    },

    async getCardReadingLike(reading) {
      const version = generation
      const read = repository.getCardReadingLike
      if (!read)
        throw new CardReadingLikeUnavailableError()
      const like = await read(reading)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return like
    },

    async setCardReadingLike(input) {
      const version = generation
      const write = repository.setCardReadingLike
      if (!write)
        throw new CardReadingLikeUnavailableError()
      const like = await write(input)
      if (version !== generation)
        throw new Error('账户已切换，请重新载入。')
      return like
    },

    async replaceRepository(nextRepository, replaceOptions = {}) {
      repository = nextRepository
      clear()
      return replaceOptions.refresh === false
        ? publish()
        : bootstrap({ activityRange })
    },
  }
}

let singleton: LearningDataFacade | undefined

export function useLearningData(): LearningDataFacade {
  if (!singleton) {
    const storage = typeof uni === 'undefined' ? undefined : uni
    singleton = createLearningDataFacade({
      repository: accountRuntimeConfig.backendMode === 'fixture'
        ? createPersistedFixtureLearningRepository(storage)
        : createLoginRequiredLearningRepository(),
    })
  }

  return singleton
}

function createLoginRequiredLearningRepository(): LearningRepository {
  const reject = async (): Promise<never> => {
    throw Object.assign(new Error('请先登录账户。'), {
      kind: 'unauthorized' as const,
      code: 'LOGIN_REQUIRED' as const,
    })
  }

  return {
    listWordTracks: reject,
    listWordbooks: reject,
    getActiveWordbookId: reject,
    setActiveWordbook: reject,
    getTrainingSession: reject,
    saveTrainingSession: reject,
    getProgress: reject,
    listBookmarks: reject,
    setBookmark: reject,
    getActivity: reject,
    getGrowthSummary: reject,
    setDailyGoal: reject,
  }
}

function createPersistedFixtureLearningRepository(
  storage?: SyncKeyValueStorage,
): LearningRepository {
  return !storage
    ? createFixtureLearningRepository({
        persistence: createMemoryLearningPersistence(),
      })
    : createFixtureLearningRepository({
        goalPersistence: {
          read: () => storage.getStorageSync('ctxa.fixture.goal-plan.v1'),
          write: (value) => {
            try {
              storage.setStorageSync('ctxa.fixture.goal-plan.v1', value)
              return true
            }
            catch { return false }
          },
        },
        persistence: createUniLearningPersistence(storage),
        legacyActiveWordbookId: readLegacyActiveWordbookPreference(storage),
      })
}

export function configureLearningData(facade: LearningDataFacade): void {
  singleton = facade
}

function getDefaultActivityRange(referenceDate: Date) {
  const to = new Date(referenceDate)
  const from = new Date(referenceDate)
  from.setDate(from.getDate() - 6)
  return {
    from: formatLocalDate(from),
    to: formatLocalDate(to),
  }
}

function createEmptySnapshot(): LearningDataSnapshot {
  return {
    goalPlan: null,
    goalPlanReady: false,
    ready: false,
    wordbooksReady: false,
    progressReady: false,
    bookmarksReady: false,
    growthReady: false,
    wordTracks: [],
    lockedWords: [],
    wordbooks: [],
    activeWordbookId: null,
    progress: null,
    bookmarks: [],
    activity: null,
    session: null,
    overallActivity: null,
    growth: null,
  }
}

function requireCurrentSession(session: TrainingSession | null): TrainingSession {
  if (!session)
    throw new Error('Start a training session before updating it')
  return session
}

function requireCurrentQuestion(
  session: TrainingSession,
  tracks: LearningWordTrack[],
): LearningQuestionV1 {
  const sessionQuestion = session.questions?.[session.questionNumber - 1]
  if (sessionQuestion)
    return sessionQuestion
  const track = tracks.find(item => (
    item.wordbookId === session.wordbookId && item.word === session.word
  ))
  const question = track ? getTrackQuestions(track)[session.questionNumber - 1] : undefined
  if (!question)
    throw new Error('The current training question is unavailable')
  return question
}

function requireChoiceId(value: string | undefined): string {
  const normalized = value?.trim()
  if (!normalized)
    throw new Error('A single-choice answer requires an option')
  return normalized
}

function requireBooleanAnswer(value: boolean | undefined): boolean {
  if (typeof value !== 'boolean')
    throw new Error('A true/false answer requires a boolean value')
  return value
}

function cloneSnapshot(value: LearningDataSnapshot): LearningDataSnapshot {
  return {
    goalPlan: value.goalPlan ? cloneGoalPlan(value.goalPlan) : null,
    goalPlanReady: value.goalPlanReady,
    ready: value.ready,
    wordbooksReady: value.wordbooksReady,
    progressReady: value.progressReady,
    bookmarksReady: value.bookmarksReady,
    growthReady: value.growthReady,
    wordTracks: value.wordTracks.map(cloneLearningWordTrack),
    lockedWords: value.lockedWords.map(word => ({ ...word })),
    wordbooks: value.wordbooks.map(wordbook => ({ ...wordbook })),
    activeWordbookId: value.activeWordbookId,
    progress: value.progress
      ? {
          ...value.progress,
          words: value.progress.words.map(word => ({ ...word })),
        }
      : null,
    bookmarks: value.bookmarks.map(bookmark => ({ ...bookmark })),
    activity: value.activity ? cloneActivity(value.activity) : null,
    session: value.session ? cloneSession(value.session) : null,
    overallActivity: value.overallActivity ? { ...value.overallActivity, days: value.overallActivity.days.map(day => ({ ...day })) } : null,
    growth: value.growth
      ? {
          ...value.growth,
          daily: { ...value.growth.daily },
          practiceDays: { ...value.growth.practiceDays },
          badges: value.growth.badges.map(badge => ({ ...badge })),
          badgeCatalog: value.growth.badgeCatalog.map(badge => ({ ...badge })),
          level: value.growth.level ? { ...value.growth.level } : value.growth.level,
        }
      : null,
  }
}

function cloneSession(session: TrainingSession): TrainingSession {
  return {
    ...session,
    answer: session.answer ? { ...session.answer } : null,
    questions: session.questions?.map(question => ({
      ...cloneLearningQuestion(question),
      selectedAnswer: question.selectedAnswer ? { ...question.selectedAnswer } : null,
      xpPreview: question.xpPreview ? { ...question.xpPreview } : question.xpPreview,
    })),
  }
}

function cloneActivity(activity: LearningActivitySummary): LearningActivitySummary {
  return {
    ...activity,
    days: activity.days.map(day => ({ ...day })),
  }
}
