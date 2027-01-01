import type { LearningGrowthSummary, TrainingEventInput, TrainingEventReward, TrainingSession } from './models'
import type { SyncKeyValueStorage } from './persistence'
import type { LearningRepository } from './repository'
import type { ServerOperationBody, ServerOperationResponse } from '@/api/generated/server-api'
import type { CardReadingLike, CardReadingRef } from '@/domain/card-reading-like'
import type { WordbookEntitlement } from '@/domain/entitlements'
import type { LearningWordTrack } from '@/domain/learning-content'
import type { ResumeEntry } from '@/domain/resume'
import type { ShareChallenge, ShareChallengeResult } from '@/domain/share-challenge'
import type { StoreProduct } from '@/domain/store'
import type { LockedWord } from '@/domain/wordbook-access'
import { HttpRequestError } from '@/api/request'
import { CardReadingLikeUnavailableError } from '@/domain/card-reading-like'
import { RedemptionError } from '@/domain/entitlements'
import { cloneLearningQuestion, reuseReadCards } from '@/domain/learning-content'
import { QuestionReportLimitError } from '@/domain/question-report'
import { listResumableSessions, pickResumableSession } from '@/domain/resume'
import { OwnShareChallengeError, ShareChallengeNotFoundError, ShareChallengeUnavailableError } from '@/domain/share-challenge'
import { StoreError } from '@/domain/store'
import { isTrialOnly } from '@/domain/wordbook-access'
import {
  isBadgeId,
  mapAccountLevel,
  mapBadgesGranted,
  mapRemoteActivity,
  mapRemoteBookmark,
  mapRemoteLearningProgress,
  mapRemoteReleaseItem,
  mapRemoteReleaseSummary,
  mapRemoteResumableSessions,
  mapRemoteStatistics,
  mapRemoteTodaySummary,
  mapRemoteTrainingSession,
  mapRemoteWordbook,
  mapSessionLevelUp,
} from './remote-dto'
import { createRemoteGoalPlan, mapRemoteGoalPlan } from './remote-goal-plan'

export type LearningRemoteMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

export interface LearningRemoteRequest {
  method: LearningRemoteMethod
  path: string
  query?: Record<string, string>
  body?: unknown
  headers?: Record<string, string>
}

export interface LearningRemoteTransport {
  request: <Response>(request: LearningRemoteRequest) => Promise<Response>
}

export interface RemoteLearningRepositoryOptions {
  goalPersistence?: { accountId: string, storage: SyncKeyValueStorage }
  authenticated?: boolean
  createId?: () => string
}

export const LEARNING_API_PATHS = {
  publicWordbooks: '/api/v1/wordbooks',
  personalWordbooks: '/api/v1/me/wordbooks',
  releaseItems: (wordbookId: string) => `/api/v1/wordbooks/${encodeURIComponent(wordbookId)}/active-release/items`,
  releaseItem: (releaseItemId: string) => `/api/v1/release-items/${encodeURIComponent(releaseItemId)}`,
  cardReadingLike: (releaseItemId: string) => `/api/v1/release-items/${encodeURIComponent(releaseItemId)}/card-reading/like`,
  learningState: '/api/v1/me/learning-state',
  activeWordbook: '/api/v1/me/active-wordbook',
  sessions: '/api/v1/training-sessions',
  session: (sessionId: string) => `/api/v1/training-sessions/${encodeURIComponent(sessionId)}`,
  events: (sessionId: string) => `/api/v1/training-sessions/${encodeURIComponent(sessionId)}/events`,
  shareChallengeIssue: (sessionId: string, questionId: string) => (
    `/api/v1/training-sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/share-challenge`
  ),
  shareChallenge: (token: string) => `/api/v1/share-challenges/${encodeURIComponent(token)}`,
  shareChallengeAnswers: (token: string) => `/api/v1/share-challenges/${encodeURIComponent(token)}/answers`,
  questionReports: (sessionId: string, questionId: string) => (
    `/api/v1/training-sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}/reports`
  ),
  wordLearningState: (wordbookId: string, releaseId: string, releaseItemId: string) => (
    `/api/v1/me/wordbooks/${encodeURIComponent(wordbookId)}`
    + `/releases/${encodeURIComponent(releaseId)}`
    + `/items/${encodeURIComponent(releaseItemId)}/learning-state`
  ),
  entitlements: '/api/v1/me/entitlements',
  redemptions: '/api/v1/me/entitlements/redemptions',
  storeProducts: '/api/v1/store/products',
  storeOrders: '/api/v1/store/orders',
  storeOrder: (orderId: string) => `/api/v1/store/orders/${encodeURIComponent(orderId)}`,
  bookmarks: '/api/v1/me/bookmarks',
  bookmark: (wordId: string) => `/api/v1/me/bookmarks/${encodeURIComponent(wordId)}`,
  statistics: '/api/v1/me/statistics',
  rewards: '/api/v1/me/rewards',
  today: '/api/v1/me/today',
  dailyGoal: '/api/v1/me/daily-goal',
  audioPlayback: (audioAssetId: string) => `/api/v1/audio-assets/${encodeURIComponent(audioAssetId)}/playback`,
} as const

/** The card's Release Item is gone, revoked or replaced: hide the like until the card reloads. */
const CARD_READING_UNAVAILABLE_CODES = new Set(['RELEASE_ITEM_NOT_FOUND', 'RELEASE_REVOKED', 'RELEASE_CHANGED'])

export class RemoteLearningNotConfiguredError extends Error {
  constructor() {
    super('Remote learning transport is not configured; use the fixture repository only for tests or local development')
    this.name = 'RemoteLearningNotConfiguredError'
  }
}

export class ReleaseRevokedError extends Error {
  readonly code = 'RELEASE_REVOKED'

  constructor() {
    super('这份内容已停用，请切换词本。')
    this.name = 'ReleaseRevokedError'
  }
}

export class ContentUpdatedError extends Error {
  readonly code = 'CONTENT_UPDATED'

  constructor() {
    super('题目内容已更新，请重新开始练习。')
    this.name = 'ContentUpdatedError'
  }
}

/** The word needs a wordbook entitlement the account does not have (Client ADR 0043). */
export class WordbookAccessRequiredError extends Error {
  readonly code = 'WORDBOOK_ACCESS_REQUIRED'

  constructor() {
    super('这个词需要词本权益。')
    this.name = 'WordbookAccessRequiredError'
  }
}

function isAccessRequiredError(error: unknown): boolean {
  return error instanceof HttpRequestError && error.code === 'WORDBOOK_ACCESS_REQUIRED'
}

function normalizeContentError(error: unknown): never {
  if (isAccessRequiredError(error))
    throw new WordbookAccessRequiredError()
  if (error instanceof HttpRequestError && (error.statusCode === 410 || error.code === 'RELEASE_REVOKED'))
    throw new ReleaseRevokedError()
  if (error instanceof HttpRequestError && (error.code === 'CONTENT_UPDATED' || error.code === 'RELEASE_CHANGED'))
    throw new ContentUpdatedError()
  throw error
}

/** Server error codes of a challenge, as the learner should understand them (Client ADR 0044 §5). */
function normalizeShareChallengeError(error: unknown): never {
  if (error instanceof HttpRequestError) {
    if (error.code === 'SHARE_CHALLENGE_NOT_FOUND')
      throw new ShareChallengeNotFoundError()
    if (error.code === 'OWN_SHARE_CHALLENGE')
      throw new OwnShareChallengeError()
    if (error.code === 'SHARE_CHALLENGE_UNAVAILABLE') {
      const details = (error.response as { details?: { wordbookId?: unknown } } | undefined)?.details
      throw new ShareChallengeUnavailableError(typeof details?.wordbookId === 'string' ? details.wordbookId : null)
    }
  }
  throw error
}

function isRevokedError(error: unknown): boolean {
  return error instanceof HttpRequestError && (error.statusCode === 410 || error.code === 'RELEASE_REVOKED')
}

function isContentUpdatedError(error: unknown): boolean {
  return error instanceof HttpRequestError && (error.code === 'CONTENT_UPDATED' || error.code === 'RELEASE_CHANGED')
}

const STORE_FAILURES = {
  PRODUCT_UNAVAILABLE: 'unavailable',
  ENTITLEMENT_ALREADY_OWNED: 'owned',
  MEMBERSHIP_ACTIVE: 'membership_active',
  PENDING_ORDER: 'pending_order',
  PAYMENT_SIGNING_FAILED: 'signing_failed',
} as const

const REDEMPTION_FAILURES = {
  REDEMPTION_CODE_INVALID: 'invalid',
  REDEMPTION_CODE_EXPIRED: 'expired',
  ENTITLEMENT_ALREADY_OWNED: 'owned',
  RATE_LIMITED: 'limited',
} as const

type RemoteEntitlement = ServerOperationResponse<'listMyEntitlements'>['items'][number]

function mapRemoteEntitlement(dto: RemoteEntitlement): WordbookEntitlement {
  return {
    entitlementId: dto.entitlementId,
    scope: dto.scope.type === 'allPaid'
      ? { type: 'allPaid' }
      : { type: 'wordbook', wordbookId: dto.scope.wordbookId, wordbookTitle: dto.scope.wordbookTitleZh },
    startsAt: dto.startsAt,
    expiresAt: dto.expiresAt,
    durationDays: dto.durationDays,
    source: dto.source,
  }
}

function createLocalId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 3) | 8).toString(16)
  })
}

/** Leaves room under the WeChat limit of 10 parallel requests for the other home resources. */
const CONTENT_READ_CONCURRENCY = 6

/** A busy Server answers 429 or 503; reading content again shortly after is safe. */
const BUSY_STATUS_CODES = new Set([429, 503])
const BUSY_RETRY_DELAYS_MS = [600, 1800]

function isBusyError(error: unknown): boolean {
  return error instanceof HttpRequestError && BUSY_STATUS_CODES.has(error.statusCode ?? 0)
}

export function createRemoteLearningRepository(
  transport: LearningRemoteTransport = createUnconfiguredLearningRemoteTransport(),
  options: RemoteLearningRepositoryOptions = {},
): LearningRepository {
  const authenticated = options.authenticated ?? true
  const createId = options.createId ?? createLocalId
  let wordbooksCache: Awaited<ReturnType<LearningRepository['listWordbooks']>> = []
  let tracksCache: LearningWordTrack[] = []
  let lockedCache: LockedWord[] = []
  let learningStateCache: ServerOperationResponse<'getMyLearningState'> | null = null
  let completedWordbookCount: number | null = null

  async function requestCardReadingLike(
    reading: CardReadingRef,
    request: Pick<LearningRemoteRequest, 'method' | 'headers'>,
  ): Promise<CardReadingLike> {
    if (!reading.releaseItemId)
      throw new CardReadingLikeUnavailableError()
    try {
      const response = await transport.request<ServerOperationResponse<'getCardReadingLike'>>({
        ...request,
        path: LEARNING_API_PATHS.cardReadingLike(reading.releaseItemId),
      })
      return { count: response.like.count, likedByMe: response.like.likedByMe }
    }
    catch (error) {
      if (error instanceof HttpRequestError && CARD_READING_UNAVAILABLE_CODES.has(error.code ?? ''))
        throw new CardReadingLikeUnavailableError()
      throw error
    }
  }

  async function loadWordbooks() {
    if (authenticated) {
      const response = await transport.request<ServerOperationResponse<'listMyWordbooks'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.personalWordbooks,
      })
      wordbooksCache = response.items.map(mapRemoteWordbook)
      completedWordbookCount = response.completedWordbookCount
    }
    else {
      const response = await transport.request<ServerOperationResponse<'listPublicWordbooks'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.publicWordbooks,
      })
      wordbooksCache = response.items
        .filter(item => item.availability === 'available')
        .map(mapRemoteWordbook)
    }
    return wordbooksCache.map(item => ({ ...item }))
  }

  async function loadLearningState() {
    if (!authenticated)
      return null
    learningStateCache = await transport.request<ServerOperationResponse<'getMyLearningState'>>({
      method: 'GET',
      path: LEARNING_API_PATHS.learningState,
    })
    return learningStateCache
  }

  let activeContentReads = 0
  const waitingContentReads: Array<() => void> = []

  /** Reads Release content a few requests at a time and waits out a busy Server. */
  async function readContent<Response>(request: LearningRemoteRequest): Promise<Response> {
    if (activeContentReads >= CONTENT_READ_CONCURRENCY)
      await new Promise<void>(resolve => waitingContentReads.push(resolve))
    else
      activeContentReads++
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await transport.request<Response>(request)
        }
        catch (error) {
          const delay = BUSY_RETRY_DELAYS_MS[attempt]
          if (delay === undefined || !isBusyError(error))
            throw error
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    }
    finally {
      // A finished read hands its place to the next one, so the count only drops when none waits.
      const next = waitingContentReads.shift()
      if (next)
        next()
      else
        activeContentReads--
    }
  }

  const pendingReleaseItems = new Map<string, Promise<LearningWordTrack>>()

  function lockWord(track: LearningWordTrack) {
    if (!track.releaseItemId || !track.wordId)
      return
    const { releaseItemId, wordId, wordbookId, word, senses, meaning, phonetics } = track
    tracksCache = tracksCache.filter(item => item.releaseItemId !== releaseItemId)
    lockedCache = [
      ...lockedCache.filter(item => item.releaseItemId !== releaseItemId),
      {
        wordbookId,
        releaseItemId,
        wordId,
        word,
        position: track.position ?? 0,
        senses,
        meaning,
        phonetics: { us: phonetics.us, uk: phonetics.uk },
        questionCount: track.questionTotal,
      },
    ]
  }

  async function loadWordTrack(key: { wordbookId: string, word: string }): Promise<LearningWordTrack> {
    const track = await findTrack(key.wordbookId, key.word)
    const { releaseId, releaseItemId } = track
    if (!track.detail || !releaseItemId)
      return track
    const pending = pendingReleaseItems.get(releaseItemId)
    if (pending)
      return pending
    const request = readContent<ServerOperationResponse<'getReleaseItem'>>({
      method: 'GET',
      path: LEARNING_API_PATHS.releaseItem(releaseItemId),
    }).then((response) => {
      const card = { ...mapRemoteReleaseItem(response), position: track.position }
      tracksCache = tracksCache.map(item => (
        item.releaseItemId === releaseItemId && item.releaseId === releaseId ? card : item
      ))
      return card
    }).catch((error) => {
      // An entitlement can end between the word list and this read.
      if (isAccessRequiredError(error))
        lockWord(track)
      else if (isRevokedError(error))
        tracksCache = tracksCache.map(item => item.releaseId === releaseId ? { ...item, availability: 'revoked' } : item)
      return normalizeContentError(error)
    }).finally(() => pendingReleaseItems.delete(releaseItemId))
    pendingReleaseItems.set(releaseItemId, request)
    return request
  }

  async function listWordbookWords(wordbook: Awaited<ReturnType<typeof loadWordbooks>>[number]) {
    const trialOnly = isTrialOnly(wordbook)
    const tracks: LearningWordTrack[] = []
    const locked: LockedWord[] = []
    let cursor: string | undefined
    do {
      const page = await readContent<ServerOperationResponse<'listActiveReleaseItems'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.releaseItems(wordbook.id),
        query: { limit: '100', ...(cursor ? { cursor } : {}) },
      })
      for (const summary of page.items) {
        const track = mapRemoteReleaseSummary(summary, { releaseId: page.releaseId, wordbookId: wordbook.id })
        if (!trialOnly || summary.access !== 'paid') {
          tracks.push(track)
          continue
        }
        locked.push({
          wordbookId: wordbook.id,
          releaseItemId: summary.releaseItemId,
          wordId: summary.wordId,
          word: summary.word,
          position: summary.position,
          senses: track.senses,
          meaning: track.meaning,
          phonetics: { us: summary.pronunciation.us, uk: summary.pronunciation.uk },
          questionCount: summary.questionCount,
        })
      }
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    return { tracks, locked }
  }

  /**
   * The words of the wordbooks from their word lists alone. Reading every card here would send one request
   * per word, so a card stays `detail: 'pending'` until `loadWordTrack` reads it.
   */
  async function listTracks(wordbookId?: string): Promise<LearningWordTrack[]> {
    const wordbooks = wordbooksCache.length ? wordbooksCache : await loadWordbooks()
    const targets = wordbooks.filter(item => (
      item.availability !== 'revoked' && (!wordbookId || item.id === wordbookId)
    ))
    const lists = await Promise.all(targets.map(listWordbookWords))
    // A published Release never changes, so a card already read from it is reused. Looked up after the
    // last page: a card may have been read while the lists were on their way.
    const loaded = reuseReadCards(lists.flatMap(list => list.tracks), tracksCache)
    const replaced = (id: string) => targets.some(wordbook => wordbook.id === id)
    tracksCache = [...tracksCache.filter(track => !replaced(track.wordbookId)), ...loaded]
    lockedCache = [...lockedCache.filter(word => !replaced(word.wordbookId)), ...lists.flatMap(list => list.locked)]
    return loaded
  }

  async function findTrack(wordbookId: string, word: string): Promise<LearningWordTrack> {
    const cached = tracksCache.find(track => track.wordbookId === wordbookId && track.word === word)
    if (cached)
      return cached
    await listTracks(wordbookId)
    const loaded = tracksCache.find(track => track.wordbookId === wordbookId && track.word === word)
    if (!loaded)
      throw new Error(`Release Item not found for ${wordbookId}/${word}`)
    return loaded
  }

  async function refreshBookmarks() {
    if (!authenticated)
      return []
    const response = await transport.request<ServerOperationResponse<'listMyBookmarks'>>({
      method: 'GET',
      path: LEARNING_API_PATHS.bookmarks,
    })
    return response.items.map(mapRemoteBookmark)
  }

  return {
    async issueAudioPlayback(audioAssetId) {
      let response: ServerOperationResponse<'issueAudioAssetPlayback'>
      try {
        response = await transport.request<ServerOperationResponse<'issueAudioAssetPlayback'>>({
          method: 'GET',
          path: LEARNING_API_PATHS.audioPlayback(audioAssetId),
        })
      }
      catch (error) {
        return normalizeContentError(error)
      }
      const expiresAt = Date.parse(response.expiresAt)
      if (response.audioAssetId !== audioAssetId || !/^https:\/\//i.test(response.playbackUrl) || !Number.isFinite(expiresAt) || expiresAt <= Date.now())
        throw new Error('Audio playback is unavailable.')
      return { url: response.playbackUrl, expiresAt }
    },
    goalPlan: authenticated ? createRemoteGoalPlan(transport, createId, options.goalPersistence) : undefined,
    async listEntitlements() {
      const response = await transport.request<ServerOperationResponse<'listMyEntitlements'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.entitlements,
      })
      return response.items.map(mapRemoteEntitlement)
    },
    async listStoreProducts(wordbookId) {
      const response = await transport.request<ServerOperationResponse<'listStoreProducts'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.storeProducts,
        query: wordbookId ? { wordbookId } : undefined,
      })
      // API 12.10.0: the regular price and its switch time come together, only while a switch is pending.
      return response.items.map(({ productId, kind, priceFen, durationDays, purchasable, reason, regularPriceFen, priceSwitchAt }): StoreProduct => ({
        productId,
        kind,
        priceFen,
        durationDays,
        purchasable,
        reason,
        regularPriceFen: regularPriceFen !== undefined && priceSwitchAt ? regularPriceFen : null,
        priceSwitchAt: regularPriceFen !== undefined && priceSwitchAt ? priceSwitchAt : null,
      }))
    },
    async createStoreOrder({ productId, wordbookId, loginCode, idempotencyKey }) {
      try {
        const response = await transport.request<ServerOperationResponse<'createStoreOrder'>>({
          method: 'POST',
          path: LEARNING_API_PATHS.storeOrders,
          headers: { 'Idempotency-Key': idempotencyKey },
          body: { productId, ...(wordbookId ? { wordbookId } : {}), loginCode } satisfies ServerOperationBody<'createStoreOrder'>,
        })
        return { orderId: response.orderId, mode: response.mode, signData: response.signData, paySig: response.paySig, signature: response.signature }
      }
      catch (error) {
        const reason = error instanceof HttpRequestError && error.code
          ? STORE_FAILURES[error.code as keyof typeof STORE_FAILURES]
          : undefined
        if (reason)
          throw new StoreError(reason)
        throw error
      }
    },
    async getStoreOrder(orderId) {
      const response = await transport.request<ServerOperationResponse<'getStoreOrder'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.storeOrder(orderId),
      })
      return {
        orderId: response.orderId,
        status: response.status,
        entitlement: response.entitlement ? mapRemoteEntitlement(response.entitlement) : null,
        badgesGranted: mapBadgesGranted(response.badgesGranted),
      }
    },
    async redeemEntitlementCode({ code, idempotencyKey }) {
      try {
        const response = await transport.request<ServerOperationResponse<'redeemEntitlementCode'>>({
          method: 'POST',
          path: LEARNING_API_PATHS.redemptions,
          headers: { 'Idempotency-Key': idempotencyKey },
          body: { code } satisfies ServerOperationBody<'redeemEntitlementCode'>,
        })
        return { entitlement: mapRemoteEntitlement(response.entitlement), badgesGranted: mapBadgesGranted(response.badgesGranted) }
      }
      catch (error) {
        const reason = error instanceof HttpRequestError && error.code
          ? REDEMPTION_FAILURES[error.code as keyof typeof REDEMPTION_FAILURES]
          : undefined
        if (reason)
          throw new RedemptionError(reason)
        throw error
      }
    },
    listWordTracks: listTracks,
    loadWordTrack,
    listLockedWords: wordbookId => lockedCache
      .filter(word => !wordbookId || word.wordbookId === wordbookId)
      .map(word => ({ ...word })),
    listWordbooks: loadWordbooks,

    async getActiveWordbookId() {
      return (await loadLearningState())?.currentWordbook?.wordbookId ?? null
    },

    async setActiveWordbook(wordbookId) {
      const body: ServerOperationBody<'setMyActiveWordbook'> = { wordbookId }
      await transport.request<ServerOperationResponse<'setMyActiveWordbook'>>({
        method: 'PUT',
        path: LEARNING_API_PATHS.activeWordbook,
        headers: { 'Idempotency-Key': createId() },
        body,
      })
      learningStateCache = null
    },

    async getTrainingSession(key) {
      const track = await findTrack(key.wordbookId, key.word)
      if (!track.releaseItemId)
        throw new Error('Release Item identity is missing')
      const wordLearningState = authenticated
        ? await transport.request<ServerOperationResponse<'getMyWordLearningState'>>({
          method: 'GET',
          path: LEARNING_API_PATHS.wordLearningState(track.wordbookId, track.releaseId, track.releaseItemId),
        })
        : null
      const body: ServerOperationBody<'createOrResumeTrainingSession'> = {
        purpose: wordLearningState?.nextPurpose ?? 'practice',
        releaseId: track.releaseId,
        releaseItemId: track.releaseItemId,
        wordbookId: track.wordbookId,
      }
      try {
        if (key.resumeOnly) {
          const sessionId = key.resumeSessionId ?? wordLearningState?.inProgressSession?.sessionId
          if (!sessionId)
            throw Object.assign(new Error('No active session to continue'), { code: 'SESSION_NOT_FOUND' })
          const response = await transport.request<ServerOperationResponse<'getTrainingSession'>>({
            method: 'GET',
            path: LEARNING_API_PATHS.session(sessionId),
          })
          const session = response.session
          if (session.wordbookId !== track.wordbookId || session.releaseItemId !== track.releaseItemId
            || session.releaseId !== track.releaseId || session.status === 'superseded' || session.status === 'revoked') {
            throw Object.assign(new Error('Session content has changed'), { code: 'CONTENT_UPDATED' })
          }
          return mapRemoteTrainingSession(session, track.word)
        }
        const response = await transport.request<ServerOperationResponse<'createOrResumeTrainingSession'>>({
          method: 'POST',
          path: LEARNING_API_PATHS.sessions,
          headers: { 'Idempotency-Key': createId() },
          body,
        })
        return mapRemoteTrainingSession(response.session, track.word)
      }
      catch (error) {
        if (isRevokedError(error))
          tracksCache = tracksCache.map(item => item.releaseId === track.releaseId ? { ...item, availability: 'revoked' } : item)
        else if (isContentUpdatedError(error))
          tracksCache = tracksCache.filter(item => item.releaseId !== track.releaseId)
        return normalizeContentError(error)
      }
    },

    async getWordCardProgress(key) {
      const track = await findTrack(key.wordbookId, key.word)
      if (!track.releaseItemId)
        throw new Error('Release Item identity is missing')
      const result = await transport.request<ServerOperationResponse<'getMyWordLearningState'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.wordLearningState(track.wordbookId, track.releaseId, track.releaseItemId),
      })
      return {
        completed: result.completed,
        needsReviewCount: result.needsReviewCount,
        hasInProgressSession: result.inProgressSession?.status === 'inProgress',
        nextPurpose: result.nextPurpose,
        answeredQuestionCount: result.inProgressSession?.handledQuestionCount ?? 0,
        questionTotal: result.inProgressSession?.questionCount ?? track.questionTotal,
      }
    },

    async saveTrainingSession() {
      throw new Error('Remote sessions accept explicit events instead of replacing session state')
    },

    async submitTrainingEvent(session, event) {
      if (!session.sessionId || session.version === undefined)
        throw new Error('Remote training event requires session identity and version')
      try {
        const response = await submitEventWithConflictRecovery(transport, session, event, createId)
        return {
          session: mapRemoteTrainingSession(
            response.session,
            session.word,
            event.type === 'skip' ? undefined : event.questionId,
          ),
          reward: response.reward,
          recovered: response.recovered,
        }
      }
      catch (error) {
        if (isRevokedError(error))
          tracksCache = tracksCache.map(item => item.releaseId === session.releaseId ? { ...item, availability: 'revoked' } : item)
        else if (isContentUpdatedError(error))
          tracksCache = tracksCache.filter(item => item.releaseId !== session.releaseId)
        return normalizeContentError(error)
      }
    },

    async getResumeTarget(wordbookId) {
      // Always a fresh read: the sessions change with every answered question.
      const state = await loadLearningState()
      const session = state ? pickResumableSession(mapRemoteResumableSessions(state), wordbookId) : null
      if (!session)
        return null
      const track = (await listTracks(wordbookId)).find(item => (
        item.releaseItemId === session.releaseItemId || item.wordId === session.wordId
      ))
      // Content that is no longer published cannot be continued.
      if (!track)
        return null
      return {
        wordbookId,
        word: track.word,
        questionNumber: session.handledQuestionCount + 1,
        questionTotal: session.questionCount,
      }
    },

    async listResumeEntries(wordbookId) {
      // Always a fresh read: the drawer must not list a group that was just finished.
      const state = await loadLearningState()
      if (!state)
        return []
      const sessions = listResumableSessions(mapRemoteResumableSessions(state), wordbookId)
      if (!sessions.length)
        return []
      const tracks = await listTracks(wordbookId)
      const entries: ResumeEntry[] = []
      for (const session of sessions) {
        const track = tracks.find(item => item.releaseItemId === session.releaseItemId)
          ?? tracks.find(item => item.wordId === session.wordId)
        if (!track) {
          // A locked word stays listed with a lock and leads to the page that grants access.
          const locked = lockedCache.find(item => item.wordbookId === wordbookId && (
            item.releaseItemId === session.releaseItemId || item.wordId === session.wordId
          ))
          if (locked) {
            entries.push({
              wordbookId,
              word: locked.word,
              purpose: session.purpose,
              handled: session.handledQuestionCount,
              total: session.questionCount,
              lastActivityAt: session.lastActivityAt,
              locked: true,
            })
          }
          continue
        }
        // Content that is no longer published cannot be continued, so it is not listed.
        if (track.availability === 'revoked')
          continue
        entries.push({
          wordbookId,
          word: track.word,
          purpose: session.purpose,
          handled: session.handledQuestionCount,
          total: session.questionCount,
          lastActivityAt: session.lastActivityAt,
        })
      }
      return entries
    },

    async getProgress(wordbookId) {
      return mapRemoteLearningProgress(
        learningStateCache ?? await loadLearningState() ?? emptyLearningState(),
        wordbookId,
      )
    },

    listBookmarks: refreshBookmarks,

    async setBookmark(input) {
      // A saved word that went back behind the trial has no track, but its bookmark still belongs to the learner.
      const { wordId } = lockedCache.find(item => item.wordbookId === input.wordbookId && item.word === input.word)
        ?? await findTrack(input.wordbookId, input.word)
      if (!wordId)
        throw new Error('Bookmark requires a stable wordId')
      if (input.bookmarked) {
        const body: ServerOperationBody<'setMyBookmark'> = { contextWordbookId: input.wordbookId }
        await transport.request<ServerOperationResponse<'setMyBookmark'>>({
          method: 'PUT',
          path: LEARNING_API_PATHS.bookmark(wordId),
          headers: { 'Idempotency-Key': createId() },
          body,
        })
      }
      else {
        await transport.request<ServerOperationResponse<'removeMyBookmark'>>({
          method: 'DELETE',
          path: LEARNING_API_PATHS.bookmark(wordId),
          headers: { 'Idempotency-Key': createId() },
        })
      }
      return refreshBookmarks()
    },

    async getActivity(query) {
      const response = await transport.request<ServerOperationResponse<'getMyStatistics'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.statistics,
        query: { window: '7d' },
      })
      return mapRemoteActivity(response, query.wordbookId)
    },

    async getOverallActivity() {
      const response = await transport.request<ServerOperationResponse<'getMyStatistics'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.statistics,
        query: { window: '7d' },
      })
      return mapRemoteStatistics(response)
    },

    async getTodaySummary() {
      const response = await transport.request<ServerOperationResponse<'getMyToday'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.today,
      })
      return mapRemoteTodaySummary(response)
    },

    async getCompletedWordbookCount() {
      if (!authenticated)
        return null
      // The count travels with the personal wordbook list, so it is as fresh as that list.
      await loadWordbooks()
      return completedWordbookCount
    },

    async getGrowthSummary() {
      const response = await transport.request<ServerOperationResponse<'getMyRewards'>>({
        method: 'GET',
        path: LEARNING_API_PATHS.rewards,
      })
      return mapRemoteGrowthSummary(response)
    },

    async reportQuestionProblem(input) {
      const body: ServerOperationBody<'reportQuestionProblem'> = input.note === null
        ? { category: input.category }
        : { category: input.category, note: input.note }
      try {
        // 201 for a new report and 200 for one already open are both accepted.
        await transport.request<ServerOperationResponse<'reportQuestionProblem'>>({
          method: 'POST',
          path: LEARNING_API_PATHS.questionReports(input.sessionId, input.questionId),
          headers: { 'Idempotency-Key': input.idempotencyKey },
          body,
        })
      }
      catch (error) {
        if (error instanceof HttpRequestError && error.code === 'REPORT_LIMIT_REACHED')
          throw new QuestionReportLimitError()
        throw error
      }
    },

    async issueShareChallenge({ sessionId, questionId }) {
      // 201 for a new token and 200 for this account's existing one are both accepted.
      const response = await transport.request<ServerOperationResponse<'issueShareChallenge'>>({
        method: 'POST',
        path: LEARNING_API_PATHS.shareChallengeIssue(sessionId, questionId),
        headers: { 'Idempotency-Key': createId() },
      })
      return { token: response.challenge.token, imageUrl: response.challenge.shareImageUrl ?? null }
    },

    async getShareChallenge(token) {
      let response: ServerOperationResponse<'getShareChallenge'>
      try {
        response = await transport.request<ServerOperationResponse<'getShareChallenge'>>({
          method: 'GET',
          path: LEARNING_API_PATHS.shareChallenge(token),
        })
      }
      catch (error) {
        normalizeShareChallengeError(error)
      }
      return mapRemoteShareChallenge(response.challenge)
    },

    async answerShareChallenge({ token, answer, idempotencyKey }) {
      const body: ServerOperationBody<'answerShareChallenge'> = { answer }
      let response: ServerOperationResponse<'answerShareChallenge'>
      try {
        response = await transport.request<ServerOperationResponse<'answerShareChallenge'>>({
          method: 'POST',
          path: LEARNING_API_PATHS.shareChallengeAnswers(token),
          headers: { 'Idempotency-Key': idempotencyKey },
          body,
        })
      }
      catch (error) {
        normalizeShareChallengeError(error)
      }
      const result: ShareChallengeResult = {
        correct: response.result.correct,
        // Absent only from an answer replayed from before API 12.9.0; the Server sends null then.
        questionAccuracy: response.result.questionAccuracy ?? null,
        wordbookId: response.result.wordbookId,
        question: cloneLearningQuestion(response.result.question),
      }
      return result
    },

    async getCardReadingLike(reading) {
      return requestCardReadingLike(reading, { method: 'GET' })
    },

    async setCardReadingLike(input) {
      return requestCardReadingLike(input, {
        method: input.liked ? 'PUT' : 'DELETE',
        headers: { 'Idempotency-Key': input.idempotencyKey },
      })
    },

    async setDailyGoal(goalQuestionCount) {
      const body: ServerOperationBody<'setMyDailyGoal'> = { goalQuestionCount }
      const response = await transport.request<ServerOperationResponse<'setMyDailyGoal'>>({
        method: 'PUT',
        path: LEARNING_API_PATHS.dailyGoal,
        headers: { 'Idempotency-Key': createId() },
        body,
      })
      return { ...response.daily }
    },
  }
}

/** Isolate malformed entries; a new valid identifier never needs a client release. */
function mapRemoteShareChallenge(dto: ServerOperationResponse<'getShareChallenge'>['challenge']): ShareChallenge {
  if (dto.status === 'unavailable')
    return { status: 'unavailable', wordbookId: dto.wordbookId }
  const { question } = dto
  return {
    status: 'available',
    wordbookId: dto.wordbookId,
    releaseItemId: dto.releaseItemId,
    wordId: dto.wordId,
    sharedByMe: dto.sharedByMe,
    word: {
      word: dto.word,
      phonetics: {
        us: dto.pronunciation.us,
        uk: dto.pronunciation.uk,
        usAudioAssetId: dto.pronunciation.usAudioAssetId ?? null,
        ukAudioAssetId: dto.pronunciation.ukAudioAssetId ?? null,
      },
    },
    question: question.questionType === 'true-false.v1'
      ? {
          ...question,
          context: { ...question.context, audioAssetId: question.context.audioAssetId ?? null, segments: question.context.segments.map(segment => ({ ...segment })) },
          statement: { ...question.statement },
        }
      : {
          ...question,
          context: { ...question.context, audioAssetId: question.context.audioAssetId ?? null, segments: question.context.segments.map(segment => ({ ...segment })) },
          prompt: { ...question.prompt },
          options: question.options.map(option => ({ ...option, text: { ...option.text } })),
        },
  }
}

function mapRemoteBadgeCatalog(assets: ServerOperationResponse<'getMyRewards'>['badgeAssets']) {
  const seen = new Set<string>()
  const publishedUrl = (value: unknown): value is string => typeof value === 'string'
    && /^https?:\/\/[^\s/@?#]+(?:\/\S*)?$/i.test(value)
  return assets.filter((asset) => {
    if (!asset || !isBadgeId(asset.badgeId) || seen.has(asset.badgeId)
      || typeof asset.name !== 'string' || !asset.name.trim()
      || typeof asset.description !== 'string' || !asset.description.trim()
      || !['silver', 'gold'].includes(asset.material)
      || !/^[a-f0-9]{16}$/.test(asset.version)
      || !publishedUrl(asset.colorUrl) || !publishedUrl(asset.grayscaleUrl)
      || !Number.isInteger(asset.width) || asset.width <= 0
      || !Number.isInteger(asset.height) || asset.height <= 0 || asset.format !== 'image/png') {
      return false
    }
    seen.add(asset.badgeId)
    return true
  }).map(asset => ({
    id: asset.badgeId,
    name: asset.name,
    description: asset.description,
    material: asset.material,
    version: asset.version,
    colorUrl: asset.colorUrl,
    grayscaleUrl: asset.grayscaleUrl,
  }))
}

function mapRemoteGrowthSummary(dto: ServerOperationResponse<'getMyRewards'>): LearningGrowthSummary {
  return {
    xpTotal: dto.xpTotal,
    pointsBalance: dto.pointsBalance,
    daily: { ...dto.daily },
    practiceDays: { ...dto.practiceDays },
    badges: dto.badges.filter(badge => isBadgeId(badge.badgeId)).map(badge => ({ ...badge })),
    badgeCatalog: mapRemoteBadgeCatalog(dto.badgeAssets),
    level: mapAccountLevel(dto.level),
    learnedWordCount: dto.learnedWordCount,
  }
}

function mapRemoteEventReward(response: ServerOperationResponse<'appendTrainingEvent'>): TrainingEventReward | null {
  // Skips carry a reward object too, but they grant nothing and never drive reward feedback.
  if (response.acceptedEvent === 'skip')
    return null
  const { reward } = response
  return {
    goalPlan: reward.goalPlan ? mapRemoteGoalPlan(reward.goalPlan, !response.idempotent && !!reward.goalPlanAchievedByEvent) : undefined,
    eventXpGranted: reward.eventXpGranted,
    xpTotal: reward.xpTotal,
    pointsBalance: reward.pointsBalance,
    goalReachedByEvent: reward.goalReachedByEvent,
    daily: { ...reward.daily },
    sessionXpGranted: reward.sessionXpGranted,
    completionPointsGranted: reward.completionPointsGranted,
    badgesGranted: reward.badgesGranted.filter(isBadgeId),
    replayed: response.idempotent,
    level: mapAccountLevel(reward.level),
    sessionLevelUp: mapSessionLevelUp(reward.sessionLevelUp),
  }
}

async function submitEventWithConflictRecovery(
  transport: LearningRemoteTransport,
  session: TrainingSession,
  event: TrainingEventInput,
  createId: () => string,
): Promise<{
    session: ServerOperationResponse<'getTrainingSession'>['session']
    reward: TrainingEventReward | null
    recovered: boolean
  }> {
  const sessionId = session.sessionId as string
  const body = toRemoteEventBody(session, event, createId())
  try {
    const response = await transport.request<ServerOperationResponse<'appendTrainingEvent'>>({
      method: 'POST',
      path: LEARNING_API_PATHS.events(sessionId),
      headers: { 'Idempotency-Key': createId() },
      body,
    })
    return { session: response.session, reward: mapRemoteEventReward(response), recovered: false }
  }
  catch (error) {
    if (!(error instanceof HttpRequestError) || !['SESSION_VERSION_CONFLICT', 'QUESTION_ALREADY_ANSWERED'].includes(error.code ?? '')) {
      throw error
    }
    // Recovery only adopts the re-read session; it never synthesizes a grant for this event.
    const current = await transport.request<ServerOperationResponse<'getTrainingSession'>>({
      method: 'GET',
      path: LEARNING_API_PATHS.session(sessionId),
    })
    return { session: current.session, reward: null, recovered: true }
  }
}

export function toRemoteEventBody(
  session: TrainingSession,
  event: TrainingEventInput,
  clientEventId: string,
): ServerOperationBody<'appendTrainingEvent'> {
  const base = {
    clientEventId,
    expectedSessionVersion: session.version ?? 0,
    questionId: event.questionId,
  }
  if (event.type === 'answer') {
    return {
      ...base,
      type: 'answer',
      answer: 'selectedOptionId' in event
        ? { kind: 'singleChoice', selectedOptionId: event.selectedOptionId }
        : { kind: 'trueFalse', value: event.value },
    }
  }
  return { ...base, type: event.type }
}

function emptyLearningState(): ServerOperationResponse<'getMyLearningState'> {
  return {
    currentWordbook: null,
    lastLearnedAt: null,
    requestId: 'local-empty',
    resumableSessions: [],
    wordbooks: [],
  }
}

export function createUnconfiguredLearningRemoteTransport(): LearningRemoteTransport {
  return {
    request: async () => {
      throw new RemoteLearningNotConfiguredError()
    },
  }
}
