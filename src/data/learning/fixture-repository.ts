import type {
  LearningActivitySummary,
  LearningBookmark,
  LearningGrowthSummary,
  LearningProgress,
  LearningWordbook,
  TrainingSession,
} from './models'
import type { LearningRepository } from './repository'
import type { CardReadingLike } from '@/domain/card-reading-like'
import type { StoreProduct } from '@/domain/store'
import type { WordbookId } from '@/domain/wordbooks'
import { getFixtureRecentLearningActivity } from '@/domain/learning-activity'
import {
  cloneLearningQuestion,
  cloneLearningWordTrack,
  fixtureWordTracks,
  getTrackQuestions,
  isLearningWordComplete,
} from '@/domain/learning-content'
import { ShareChallengeNotFoundError } from '@/domain/share-challenge'
import { wordbookDefinitions } from '@/domain/wordbooks'
import { createFixtureGoalPlan } from './fixture-goal-plan'
import {
  createMemoryLearningPersistence,
  hydrateLearningState,
  type LearningPersistence,
  serializeLearningState,
} from './persistence'
import {
  applyActiveWordbook,
  applyBookmark,
  applyTrainingSession,
  cloneLearningState,
  formatLocalDate,
  getTrainingSessionKey,
  type PersistedLearningStateV1,
} from './state'

export interface FixtureLearningRepositoryOptions {
  goalPersistence?: LearningPersistence
  persistence?: LearningPersistence
  now?: () => Date
  activeWordbookId?: WordbookId | null
  legacyActiveWordbookId?: WordbookId | null
}

export function createFixtureLearningRepository(
  options: FixtureLearningRepositoryOptions = {},
): LearningRepository {
  const persistence = options.persistence ?? createMemoryLearningPersistence()
  const now = options.now ?? (() => new Date())
  const fallbackActiveWordbookId = options.activeWordbookId
    ?? options.legacyActiveWordbookId
    ?? null
  const fallback = createFixtureLearningState(now(), fallbackActiveWordbookId)
  let state = hydrateLearningState(persistence.read(), fallback)
  let goalQuestionCount: number | null = null
  const goals = createFixtureGoalPlan(now, options.goalPersistence)
  // Mock likes: zero, a few and a K-level count so the pill can be checked without the Server.
  const fixtureLikes = new Map<string, CardReadingLike>()
  function fixtureLike(word: string): CardReadingLike {
    const seeded = [0, 7, 1286][[...word].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3] ?? 0
    return { ...(fixtureLikes.get(word) ?? { count: seeded, likedByMe: false }) }
  }

  function fixtureGrowth(): LearningGrowthSummary {
    return {
      xpTotal: 0,
      pointsBalance: 0,
      daily: {
        date: formatLocalDate(now()),
        timezone: 'Asia/Shanghai',
        goalQuestionCount,
        handledQuestionCount: 0,
        goalReached: false,
      },
      practiceDays: {
        currentStreak: 0,
        longestStreak: 0,
        totalDays: 0,
        lastCompletedDate: null,
      },
      badges: [],
      badgeCatalog: [],
      // Without level settings the Server reports the structural start: Lv 1 from 0 XP, no next level.
      level: { level: 1, levelStartXp: 0, nextLevelXp: null },
      learnedWordCount: 0,
    }
  }

  function persist(next: PersistedLearningStateV1) {
    state = next
    persistence.write(serializeLearningState(state))
  }

  return {
    goalPlan: goals.port,
    async listWordTracks(wordbookId) {
      return fixtureWordTracks
        .filter(track => !wordbookId || track.wordbookId === wordbookId)
        .map(cloneLearningWordTrack)
    },

    async listWordbooks() {
      return wordbookDefinitions.map((wordbook): LearningWordbook => {
        const progress = state.progress[wordbook.id]
        return {
          id: wordbook.id,
          exam: wordbook.exam,
          title: wordbook.title,
          englishTitle: wordbook.englishTitle,
          description: wordbook.description,
          coverUrl: wordbook.coverUrl,
          thumbnailUrl: wordbook.thumbnailUrl,
          completedWordCount: progress.completedWordCount,
          vocabularyTotal: progress.vocabularyTotal,
          hasLearningRecord: wordbook.hasLearningRecord || progress.completedWordCount > 0,
        }
      })
    },

    async getActiveWordbookId() {
      return state.activeWordbookId
    },

    async setActiveWordbook(wordbookId) {
      persist(applyActiveWordbook(state, wordbookId))
    },

    async getTrainingSession(key) {
      const session = state.sessions[getTrainingSessionKey(key.wordbookId, key.word)]
      if (!session)
        throw new Error(`Fixture training session not found: ${key.wordbookId}/${key.word}`)

      if (key.resumeSessionId && key.resumeSessionId !== session.sessionId)
        throw Object.assign(new Error('Fixture session has changed'), { code: 'SESSION_NOT_FOUND' })
      if (key.resumeOnly && session.questions?.length)
        return cloneSession(session)

      const track = fixtureWordTracks.find(item => item.wordbookId === key.wordbookId && item.word === key.word)
      if (!track)
        throw new Error(`Fixture content not found: ${key.wordbookId}/${key.word}`)
      const questions = getTrackQuestions(track).map(question => ({
        ...question,
        state: session.completed ? 'answeredCorrect' as const : 'pending' as const,
        correct: session.completed ? true : null,
        handledAt: session.completed ? session.updatedAt : null,
        deferredAt: null,
        needsReview: false,
        selectedAnswer: null,
        // Fixture rewards are all zero, so every preview is zero as well.
        xpPreview: { base: 0, correctBonus: 0, claimedToday: false },
      }))
      return cloneSession({
        ...session,
        questionTotal: questions.length,
        questionNumber: Math.min(session.questionNumber, questions.length),
        answeredQuestionCount: session.completed ? questions.length : 0,
        questions,
      })
    },

    // Mock data for the progress drawer: the wordbook's first words as unfinished groups across
    // today, yesterday and earlier, so every section shows in explicit Mock mode.
    async listResumeEntries(wordbookId) {
      const now = Date.now()
      const hour = 3600 * 1000
      const samples = [
        { handled: 3, total: 5, purpose: 'practice' as const, ago: 2 * hour },
        { handled: 1, total: 4, purpose: 'review' as const, ago: 26 * hour },
        { handled: 2, total: 6, purpose: 'practice' as const, ago: 80 * hour },
      ]
      return fixtureWordTracks
        .filter(track => track.wordbookId === wordbookId)
        .slice(0, samples.length)
        .map((track, index) => ({
          wordbookId,
          word: track.word,
          purpose: samples[index].purpose,
          handled: samples[index].handled,
          total: samples[index].total,
          lastActivityAt: new Date(now - samples[index].ago).toISOString(),
        }))
    },

    async getWordCardProgress(key) {
      const progress = state.progress[key.wordbookId]?.words.find(item => item.word === key.word)
      const track = fixtureWordTracks.find(item => item.wordbookId === key.wordbookId && item.word === key.word)
      if (!track)
        throw new Error('Fixture content not found')
      const session = state.sessions[getTrainingSessionKey(key.wordbookId, key.word)]
      const hasInProgressSession = !!session && !session.completed
      return {
        completed: progress?.completed ?? false,
        needsReviewCount: session?.questions?.filter(question => question.needsReview).length ?? (session?.needsReview ? 1 : 0),
        hasInProgressSession,
        nextPurpose: hasInProgressSession ? session.purpose ?? 'practice' : session?.needsReview ? 'review' : 'practice',
        answeredQuestionCount: progress?.answeredQuestionCount ?? 0,
        questionTotal: progress?.questionTotal ?? track.questionTotal,
      }
    },

    async saveTrainingSession(session) {
      persist(applyTrainingSession(state, session, formatLocalDate(now())))
      return cloneSession(state.sessions[getTrainingSessionKey(session.wordbookId, session.word)])
    },

    async submitTrainingEvent(session, event) {
      const questions = session.questions?.map(question => ({ ...question })) ?? []
      const index = questions.findIndex(question => question.questionId === event.questionId)
      if (index < 0)
        throw new Error(`Fixture question not found: ${event.questionId}`)
      const question = questions[index]
      const timestamp = now().toISOString()
      if (event.type === 'skip') {
        questions[index] = { ...question, deferredAt: timestamp }
      }
      else if (event.type === 'reveal') {
        questions[index] = {
          ...question,
          state: 'revealed',
          correct: false,
          handledAt: timestamp,
          needsReview: true,
        }
      }
      else {
        const correct = question.questionType === 'true-false.v1'
          ? 'value' in event && question.solution.answer.value === event.value
          : 'selectedOptionId' in event && question.solution.answer.optionId === event.selectedOptionId
        questions[index] = {
          ...question,
          state: correct ? 'answeredCorrect' : 'answeredIncorrect',
          correct,
          handledAt: timestamp,
          needsReview: !correct,
          selectedAnswer: 'value' in event
            ? { value: event.value }
            : { selectedOptionId: event.selectedOptionId },
        }
      }
      const handled = questions.filter(item => item.state !== 'pending').length
      const completed = handled === questions.length
      const nextPending = questions.find(item => item.state === 'pending' && !item.deferredAt)
        ?? questions.find(item => item.state === 'pending')
      const active = event.type === 'skip' ? nextPending ?? questions[index] : questions[index]
      const next: TrainingSession = {
        ...session,
        questions,
        questionNumber: active.position,
        answeredQuestionCount: handled,
        completed,
        status: completed ? 'completed' : 'inProgress',
        step: event.type === 'skip' ? 'question' : 'feedback',
        answer: event.type === 'skip'
          ? null
          : event.type === 'reveal'
            ? { mode: 'revealed', choiceId: null, correct: false }
            : {
                mode: 'choice',
                choiceId: 'value' in event ? String(event.value) : event.selectedOptionId,
                correct: questions[index].correct === true,
              },
        needsReview: questions.some(item => item.needsReview),
        updatedAt: timestamp,
      }
      persist(applyTrainingSession(state, next, formatLocalDate(now())))
      if (event.type !== 'skip')
        goals.record(event.questionId, session.word, completed)
      // The fixture has no reward engine, and Client never estimates grant amounts.
      return { session: cloneSession(next), reward: null, recovered: false }
    },

    async getProgress(wordbookId) {
      return cloneProgress(state.progress[wordbookId])
    },

    async listBookmarks(filter) {
      return state.bookmarks
        .filter(bookmark => !filter?.wordbookId || bookmark.wordbookId === filter.wordbookId)
        .map(bookmark => ({ ...bookmark }))
    },

    async setBookmark(input) {
      persist(applyBookmark(state, input, now().toISOString()))
      return state.bookmarks.map(bookmark => ({ ...bookmark }))
    },

    async getActivity(query) {
      if (query.from > query.to)
        throw new RangeError('Learning activity range must start on or before it ends')

      const days = state.activity[query.wordbookId]
        .filter(day => day.date >= query.from && day.date <= query.to)
        .map(day => ({ ...day }))

      return {
        wordbookId: query.wordbookId,
        from: query.from,
        to: query.to,
        completedWordCount: days.reduce((total, day) => total + day.completedWordCount, 0),
        days,
      } satisfies LearningActivitySummary
    },

    async getGrowthSummary() {
      return fixtureGrowth()
    },

    // The Mock account has no rewards yet, so its day is empty rather than invented.
    async getTodaySummary() {
      return { date: formatLocalDate(now()), handledQuestionCount: 0, xpGranted: 0, pointsGranted: 0, wordbooks: [] }
    },

    async getCompletedWordbookCount() {
      return 0
    },

    async setDailyGoal(value) {
      goalQuestionCount = value
      return fixtureGrowth().daily
    },

    // Local fixture mode keeps no reports; it only lets the sheet be exercised.
    async reportQuestionProblem() {},

    // Mock links name the fixture word and question, so a reopened Mock app can still read them.
    async issueShareChallenge({ questionId }) {
      const found = findFixtureQuestion(questionId)
      if (!found)
        throw new ShareChallengeNotFoundError()
      return { token: `mock-${found.trackIndex}-${found.questionIndex}`, imageUrl: null }
    },

    async getShareChallenge(token) {
      const found = readFixtureToken(token)
      if (!found)
        throw new ShareChallengeNotFoundError()
      const { solution: _solution, ...question } = found.question
      return {
        status: 'available',
        wordbookId: found.track.wordbookId,
        releaseItemId: found.track.releaseItemId ?? found.track.word,
        wordId: found.track.wordId ?? found.track.word,
        sharedByMe: false,
        word: { word: found.track.word, phonetics: { ...found.track.phonetics } },
        question,
      }
    },

    async answerShareChallenge({ token, answer }) {
      const found = readFixtureToken(token)
      if (!found)
        throw new ShareChallengeNotFoundError()
      const { question } = found
      const correct = question.questionType === 'true-false.v1'
        ? answer.kind === 'trueFalse' && answer.value === question.solution.answer.value
        : answer.kind === 'singleChoice' && answer.selectedOptionId === question.solution.answer.optionId
      // Fixture accuracy: a true-or-false question has too few answers yet; a single choice shows a rate.
      const questionAccuracy = question.questionType === 'true-false.v1' ? null : 62
      return { correct, questionAccuracy, wordbookId: found.track.wordbookId, question: cloneLearningQuestion(question) }
    },

    async getCardReadingLike(reading) {
      return fixtureLike(reading.word)
    },

    async setCardReadingLike(input) {
      const like = fixtureLike(input.word)
      if (like.likedByMe !== input.liked)
        fixtureLikes.set(input.word, { count: like.count + (input.liked ? 1 : -1), likedByMe: input.liked })
      return fixtureLike(input.word)
    },

    // Mock store: the yearly membership is at a launch price that returns in 90 days, the quarterly
    // has no scheduled switch, TOEFL can be bought alone and IELTS has no wordbook item (no price tier).
    async listStoreProducts(wordbookId) {
      const switchAt = new Date(now().getTime() + 90 * 24 * 60 * 60 * 1000).toISOString()
      const memberships: StoreProduct[] = [
        { productId: 'mock_membership_quarter', kind: 'quarterly', priceFen: 6900, durationDays: 90, purchasable: true, reason: null, regularPriceFen: null, priceSwitchAt: null },
        { productId: 'mock_membership_year', kind: 'yearly', priceFen: 19900, durationDays: 365, purchasable: true, reason: null, regularPriceFen: 29900, priceSwitchAt: switchAt },
      ]
      if (wordbookId !== 'toefl')
        return memberships
      return [
        { productId: 'mock_tier_standard', kind: 'wordbook', priceFen: 2990, durationDays: null, purchasable: true, reason: null, regularPriceFen: null, priceSwitchAt: null },
        ...memberships,
      ]
    },

  }
}

export function createFixtureLearningState(
  referenceDate: Date,
  activeWordbookId: WordbookId | null = null,
): PersistedLearningStateV1 {
  const nowIso = referenceDate.toISOString()
  const progress = Object.fromEntries(wordbookDefinitions.map((wordbook) => {
    const words = fixtureWordTracks
      .filter(track => track.wordbookId === wordbook.id)
      .map(track => ({
        word: track.word,
        answeredQuestionCount: track.questionCompleted,
        questionTotal: track.questionTotal,
        completed: isLearningWordComplete(track),
        updatedAt: nowIso,
      }))

    return [wordbook.id, {
      wordbookId: wordbook.id,
      completedWordCount: wordbook.completedWordCount,
      vocabularyTotal: wordbook.vocabularyTotal,
      words,
    } satisfies LearningProgress]
  })) as Record<WordbookId, LearningProgress>

  const sessions = Object.fromEntries(fixtureWordTracks.map((track) => {
    const wordbookId = track.wordbookId
    const questionTotal = getTrackQuestions(track).length
    const completed = isLearningWordComplete(track)
    const session: TrainingSession = {
      wordbookId,
      word: track.word,
      questionNumber: 1,
      questionTotal,
      answeredQuestionCount: completed ? questionTotal : 0,
      step: 'question',
      answer: null,
      needsReview: false,
      completed,
      updatedAt: nowIso,
    }
    return [getTrainingSessionKey(wordbookId, track.word), session]
  }))

  const bookmarkedWords = ['prized', 'congratulation', 'prize']
  const bookmarks: LearningBookmark[] = bookmarkedWords.map((word, index) => {
    const track = fixtureWordTracks.find(item => item.word === word)
    if (!track)
      throw new Error(`Fixture bookmark word not found: ${word}`)
    const createdAt = new Date(referenceDate)
    createdAt.setDate(createdAt.getDate() - index)
    return {
      wordbookId: track.wordbookId,
      word: track.word,
      createdAt: createdAt.toISOString(),
    }
  })

  return cloneLearningState({
    version: 1,
    activeWordbookId,
    sessions,
    progress,
    bookmarks,
    activity: {
      ielts: createFixtureActivity('ielts', referenceDate),
      toefl: createFixtureActivity('toefl', referenceDate),
    },
  })
}

function createFixtureActivity(wordbookId: WordbookId, referenceDate: Date) {
  return getFixtureRecentLearningActivity(wordbookId, referenceDate).map((day, index) => {
    const date = new Date(referenceDate)
    date.setDate(date.getDate() - (6 - index))
    return {
      date: formatLocalDate(date),
      completedWordCount: day.completedWordCount,
    }
  })
}

function findFixtureQuestion(questionId: string) {
  for (const [trackIndex, track] of fixtureWordTracks.entries()) {
    const questionIndex = getTrackQuestions(track).findIndex(question => question.questionId === questionId)
    if (questionIndex >= 0)
      return { trackIndex, questionIndex }
  }
  return null
}

function readFixtureToken(token: string) {
  const match = /^mock-(\d+)-(\d+)/.exec(token)
  const track = match ? fixtureWordTracks[Number(match[1])] : undefined
  const question = track ? getTrackQuestions(track)[Number(match![2])] : undefined
  return track && question ? { track, question } : null
}

function cloneSession(session: TrainingSession): TrainingSession {
  return {
    ...session,
    answer: session.answer ? { ...session.answer } : null,
    questions: session.questions?.map(question => ({
      ...cloneLearningQuestion(question),
      selectedAnswer: question.selectedAnswer ? { ...question.selectedAnswer } : null,
    })),
  }
}

function cloneProgress(progress: LearningProgress): LearningProgress {
  return {
    ...progress,
    words: progress.words.map(word => ({ ...word })),
  }
}
