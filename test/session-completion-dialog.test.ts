import type { GoalPlan } from '../src/domain/goal-plan'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { useQuestionReport } from '../src/composables/useQuestionReport'
import navigation from '../src/custom-tab-bar/navigation.json'
import { createFixtureLearningRepository } from '../src/data/learning'
import { describeLevelUp } from '../src/domain/account-level'
import { createBadgeCelebrations } from '../src/domain/badge-celebrations'
import { describeGoalMoment, GOAL_MOMENT_STAY_MS, shouldCelebrateDailyGoal } from '../src/domain/daily-goal'
import { goalPlanRows } from '../src/domain/goal-plan'
import { correctAnswerXpGain } from '../src/domain/rewards'
import { createSessionCursorStore } from '../src/domain/session-continuation'
import { viewSessionQuestion } from '../src/domain/session-navigation'
import { projectSessionQuestion } from '../src/domain/session-presentation'
import { createForegroundClock, summarizeCompletedSession } from '../src/domain/session-summary'
import { describeTodayPlanGoal } from '../src/domain/today'
import { getWordCardActionLabel } from '../src/domain/word-card'
import { createPracticeTimeReporter } from '../src/services/practice-time-reporter'
import { badgeCatalog } from './helpers/badges'

// Run the actual page orchestration with platform/repository boundaries stubbed. No browser or
// duplicate state machine: this exercises completion, dismissal, reopening and late async results.
const page = readFileSync('src/pages/session/index.vue', 'utf8')
const script = page.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import .*$/gm, '')
  .replace(/\/\/ #ifdef H5[\s\S]*?\/\/ #endif/g, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => {
  cleanup.splice(0).forEach(fn => fn())
  vi.useRealTimers()
})

function setup(goalPlan: GoalPlan | null = null) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const advance = vi.fn()
  const answer = vi.fn()
  const reveal = vi.fn()
  const viewQuestion = vi.fn()
  const getTodaySummary = vi.fn()
  const loadBuddy = vi.fn().mockResolvedValue(null)
  const onShow: (() => void)[] = []
  const onHide: (() => void)[] = []
  const reportTime = vi.fn().mockImplementation(async body => ({ clockId: 'clock', sequence: body.action === 'start' ? 0 : body.sequence, status: body.action === 'pause' ? 'paused' : 'active' }))
  const learning = { advanceSession: advance, answerSession: answer, revealSessionAnswer: reveal, reportPracticeHeartbeat: reportTime, viewSessionQuestion: viewQuestion, getTodaySummary }
  const medals = createBadgeCelebrations()
  medals.setAccount('account-a')
  medals.setPresentationAllowed(true)
  cleanup.push(() => medals.setAccount(null))
  const cursorStore = createSessionCursorStore()
  const switchTab = vi.fn()
  const navigate = vi.fn()
  const redirect = vi.fn()
  const scrollTo = vi.fn()
  const toast = vi.fn()
  const haptic = vi.fn()
  const progress = vi.fn().mockResolvedValue({ completed: true, nextPurpose: 'practice', hasInProgressSession: false, answeredQuestionCount: 10, questionTotal: 10 })
  Object.assign(learning, { getWordCardProgress: progress })
  const api = scope.run(() => runInNewContext(`${compiled}\n({
    trainingSession, wordTrack, uiStatus, completionOpen, completionAnimated, pageActive,
    completionReward, completionSummary, companionBundle, translationsOpen, viewStage,
    showCompletion, closeCompletion, nextQuestion, previousQuestion, previousQuestionDisabled, chooseContext, revealAnswer,
    selectedChoiceId, answerMode, xpGain, practiceAgain, completionActionLabel, completionProgressLoading,
    rememberEventOutcome, returnToWordCard, advancingSession, celebrateDailyGoal, learningSnapshot, goalAnnouncement,
    openGoalInfo, goalInfoOpen, goalTodaySummary, goalSummaryLoading, goalSummaryError, loadGoalTodaySummary,
    contentArrivalKey, showMoreExplanation, backToAnswerComparison, navigateFromSession, sessionOwner,
    resultFresh, answerAnnouncement, practiceHeader, questionBody, questionProbe, toggleTranslations, completionLevelUp
  })`, {
    ref,
    computed,
    watch,
    nextTick,
    definePage: () => {},
    usePageCanvas: () => ref(''),
    onLoad: () => {},
    onMounted: () => {},
    onUnmounted: (fn: () => void) => cleanup.push(fn),
    onPageScroll: () => {},
    onShareAppMessage: () => {},
    onShow: (fn: () => void) => onShow.push(fn),
    onHide: (fn: () => void) => onHide.push(fn),
    onUnload: (fn: () => void) => cleanup.push(fn),
    onBeforeUnmount: (fn: () => void) => cleanup.push(fn),
    useLearningData: () => learning,
    useQuestionReport,
    useSessionProgressDrawer: () => ({ open: ref(false), current: ref(null), sections: ref([]), count: ref(0), loading: ref(false), failed: ref(false), now: ref(new Date()), load: vi.fn(), toggle: vi.fn(), close: vi.fn() }),
    wordCardEntryUrl: () => '/pages/session/index',
    useAudioPlayback: () => ({ stop: vi.fn(), play: vi.fn() }),
    useBadgeCelebrations: () => ({
      receiveEvent: medals.receiveEvent,
      getAccountId: () => medals.getSnapshot().accountId,
      hasPending: () => medals.getSnapshot().badges.length > 0,
      async presentPending(delayMs = 0) {
        const owner = medals.getSnapshot().accountId
        if (!owner)
          return false
        if (delayMs)
          await new Promise(resolve => setTimeout(resolve, delayMs))
        return medals.presentPending(owner, badgeCatalog)
      },
    }),
    useLearningSnapshot: () => ref({ growth: null, bookmarks: [], wordbooks: [], goalPlan }),
    describeWeekQuestions: () => null,
    useAppHeaderScroll: () => ({ headerScrolled: ref(false), updateHeaderScroll: vi.fn() }),
    useBuddyData: () => ({ loadCurrentBundle: loadBuddy }),
    sessionCursorStore: cursorStore,
    navigation,
    createPracticeTimeReporter,
    goalPlanRows,
    describeTodayPlanGoal,
    projectSessionQuestion,
    createForegroundClock,
    summarizeCompletedSession,
    getWordCardActionLabel,
    correctAnswerXpGain,
    questionXpPreviewAmount: () => null,
    shouldCelebrateDailyGoal,
    describeGoalMoment,
    GOAL_MOMENT_STAY_MS,
    Date,
    setTimeout,
    clearTimeout,
    clearInterval,
    showToast: toast,
    playHaptic: haptic,
    describeLevelUp,
    uni: { switchTab, reLaunch: navigate, redirectTo: redirect, pageScrollTo: scrollTo },
  }))!
  viewQuestion.mockImplementation((position: number) => viewSessionQuestion(api.trainingSession.value, position))
  api.wordTrack.value = { word: 'prized', questionTotal: 10 }
  api.trainingSession.value = {
    sessionId: 'completed-session',
    purpose: 'practice',
    word: 'prized',
    wordbookId: 'toefl',
    completed: true,
    questionNumber: 10,
    answer: { choiceId: 'a' },
    questions: [],
  }
  api.uiStatus.value = 'ready'
  api.completionReward.value = {
    sessionXpGranted: 14,
    completionPointsGranted: 2,
    badgesGranted: [],
    daily: { goalQuestionCount: 10, handledQuestionCount: 10, goalReached: true },
  }
  return { cursorStore, switchTab, api, advance, answer, reveal, loadBuddy, onShow, onHide, medals, navigate, redirect, progress, reportTime, getTodaySummary, scrollTo, toast, haptic }
}

async function setupPending(trueFalse?: { value: boolean }) {
  const page = setup()
  const session = await createFixtureLearningRepository().getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
  const pending = {
    ...session.questions![0],
    ...(trueFalse && {
      questionType: 'true-false.v1',
      statement: { en: 'The object is valued.', zh: '该物品备受珍视。' },
      solution: { answer: trueFalse, explanationZh: '', evidence: [] },
    }),
    position: 1,
    state: 'pending',
    selectedAnswer: null,
  }
  page.api.trainingSession.value = { ...session, completed: false, questionNumber: 1, questions: [pending] }
  const outcome = (state: string, replayed = false) => ({
    session: { ...page.api.trainingSession.value, questions: [{ ...pending, state }] },
    reward: { replayed, badgesGranted: [], eventXpGranted: 0 },
  })
  return { ...page, pending, outcome }
}

describe('answer feedback', () => {
  it.each([true, false])('marks the choices, vibrates once and shows no toast (correct=%s)', async (correct) => {
    const { api, answer, toast, haptic, pending, outcome } = await setupPending()
    answer.mockResolvedValue(outcome(correct ? 'answeredCorrect' : 'answeredIncorrect'))
    await api.chooseContext('a')
    const choices = projectSessionQuestion(pending as never, true).choices
    const index = choices.findIndex(choice => choice.correct)
    expect(toast).not.toHaveBeenCalled()
    expect(haptic).toHaveBeenCalledExactlyOnceWith(correct ? 'correct' : 'incorrect')
    expect(api.answerAnnouncement.value).toBe(correct ? '答对了' : `答错了，正确答案：${String.fromCharCode(65 + index)} ${choices[index].label}`)
    expect(api.resultFresh.value).toBe(true)
    expect(api.translationsOpen.value).toBe(true)
  })

  it('names the correct judgment without a letter', async () => {
    const { api, answer, outcome } = await setupPending({ value: false })
    answer.mockResolvedValue(outcome('answeredIncorrect'))
    await api.chooseContext('true')
    expect(api.answerAnnouncement.value).toBe('答错了，正确答案：错误')
  })

  it('selects at once and clears the choice when saving fails', async () => {
    const { api, answer, toast, haptic } = await setupPending()
    let fail!: (error: Error) => void
    answer.mockReturnValue(new Promise((_, reject) => fail = reject))
    const choosing = api.chooseContext('b')
    expect(api.selectedChoiceId.value).toBe('b')
    await vi.waitFor(() => expect(answer).toHaveBeenCalled())
    fail(new Error('offline'))
    await choosing
    expect(api.selectedChoiceId.value).toBeNull()
    expect(api.translationsOpen.value).toBe(false)
    expect(haptic).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledExactlyOnceWith('答案没有保存，请重试', 'error')
  })

  it('stays silent for a replayed answer and a revealed one', async () => {
    const replayed = await setupPending()
    replayed.answer.mockResolvedValue(replayed.outcome('answeredCorrect', true))
    await replayed.api.chooseContext('a')
    const revealed = await setupPending()
    revealed.reveal.mockResolvedValue(revealed.outcome('revealed'))
    await revealed.api.revealAnswer()
    for (const { api, haptic } of [replayed, revealed]) {
      expect(haptic).not.toHaveBeenCalled()
      expect(api.resultFresh.value).toBe(false)
      expect(api.translationsOpen.value).toBe(true)
    }
  })

  it('moves the content by what opens above the choice, together with the translations', async () => {
    const { api, answer, outcome } = await setupPending()
    const openAtShift: boolean[] = []
    const prepareShift = vi.fn().mockResolvedValue(() => openAtShift.push(api.translationsOpen.value))
    const releaseRoom = vi.fn()
    api.practiceHeader.value = { prepareShift, releaseRoom }
    api.questionBody.value = [{ measureChoice: async () => 300 }]
    api.questionProbe.value = [{ measureChoice: async () => 412.4 }]
    answer.mockResolvedValue(outcome('answeredCorrect'))
    await api.chooseContext('a')
    expect(prepareShift).toHaveBeenCalledExactlyOnceWith(112)
    expect(openAtShift).toEqual([false])
    expect(api.translationsOpen.value).toBe(true)
    api.toggleTranslations()
    expect(releaseRoom).toHaveBeenCalledOnce()
  })

  it('leaves the page still when the translations were already open', async () => {
    const { api, answer, outcome } = await setupPending()
    const prepareShift = vi.fn()
    api.practiceHeader.value = { prepareShift, releaseRoom: vi.fn() }
    api.translationsOpen.value = true
    answer.mockResolvedValue(outcome('answeredCorrect'))
    await api.chooseContext('a')
    expect(prepareShift).not.toHaveBeenCalled()
  })

  it('opens the translations even when nothing can be measured', async () => {
    const { api, answer, outcome } = await setupPending()
    api.questionBody.value = { measureChoice: () => new Promise(() => {}) }
    answer.mockResolvedValue(outcome('answeredCorrect'))
    await api.chooseContext('a')
    expect(api.translationsOpen.value).toBe(true)
  })

  it('moves to the next question without a message or the previous result', async () => {
    const { api, answer, advance, toast, outcome } = await setupPending()
    answer.mockResolvedValue(outcome('answeredCorrect'))
    await api.chooseContext('a')
    advance.mockResolvedValue({ ...api.trainingSession.value, questionNumber: 2 })
    await api.nextQuestion()
    expect(toast).not.toHaveBeenCalled()
    expect(api.resultFresh.value).toBe(false)
    expect(api.answerAnnouncement.value).toBe('')
  })
})

// The practice header scrolls back to the top whenever this key changes (Client ADR 0044 §1).
it('restarts content arrival on question and explanation navigation only', async () => {
  const { api } = setup()
  const session = await createFixtureLearningRepository().getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
  const first = { ...session.questions![0], position: 1, state: 'revealed', selectedAnswer: null }
  const second = { ...first, position: 2, questionId: 'next-question' }
  api.trainingSession.value = { ...session, questionNumber: 1, questionTotal: 2, questions: [first, second] }
  await nextTick()
  const initialMotion = api.contentArrivalKey.value
  expect(initialMotion).toBeTruthy()
  api.showMoreExplanation()
  await nextTick()
  expect(api.contentArrivalKey.value).not.toBe(initialMotion)
  api.backToAnswerComparison()
  await nextTick()
  expect(api.contentArrivalKey.value).toBe(initialMotion)
  api.trainingSession.value = viewSessionQuestion(api.trainingSession.value, 2)
  await nextTick()
  expect(api.contentArrivalKey.value).not.toBe(initialMotion)
  const lastMotion = api.contentArrivalKey.value
  api.trainingSession.value = { ...api.trainingSession.value, version: 99 }
  api.translationsOpen.value = !api.translationsOpen.value
  await nextTick()
  await nextTick()
  expect(api.contentArrivalKey.value).toBe(lastMotion)
})

describe('goal dialog daily statistics', () => {
  const plan: GoalPlan = { onboarding: 'completed', targets: { questions: 18, minutes: 25, words: 5 }, enabled: true, date: '2026-10-31', timezone: 'Asia/Shanghai', progress: { questions: 14, seconds: 6600, words: 2 }, achievement: null }
  const summary = { date: plan.date, handledQuestionCount: 24, xpGranted: 123, pointsGranted: 8, wordbooks: [] }

  it('loads independent day totals on opening and rejects a response after closing', async () => {
    const { api, getTodaySummary } = setup(plan)
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    await nextTick()
    let resolve!: (value: typeof summary) => void
    getTodaySummary.mockReturnValueOnce(new Promise((done) => {
      resolve = done
    }))
    api.openGoalInfo()
    expect(getTodaySummary).toHaveBeenCalledOnce()
    expect(api.goalSummaryLoading.value).toBe(true)
    api.goalInfoOpen.value = false
    resolve(summary)
    await nextTick()
    expect(api.goalTodaySummary.value).toBeNull()
    getTodaySummary.mockResolvedValueOnce(summary)
    api.openGoalInfo()
    await vi.waitFor(() => expect(api.goalTodaySummary.value).toEqual(summary))
    expect(api.goalSummaryLoading.value).toBe(false)
  })

  it('rejects a different business day, allows retry, and clears totals on background', async () => {
    const { api, getTodaySummary } = setup(plan)
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    await nextTick()
    getTodaySummary.mockResolvedValueOnce({ ...summary, date: '2026-10-30' })
    api.openGoalInfo()
    await vi.waitFor(() => expect(api.goalSummaryError.value).toBe(true))
    expect(api.goalTodaySummary.value).toBeNull()
    expect(api.goalSummaryError.value).toBe(true)
    getTodaySummary.mockResolvedValueOnce(summary)
    await api.loadGoalTodaySummary()
    expect(api.goalTodaySummary.value).toEqual(summary)
    expect(api.goalSummaryError.value).toBe(false)
    api.pageActive.value = false
    expect(api.goalTodaySummary.value).toBeNull()
  })
})

describe('session completion dialog orchestration', () => {
  it.each(['practice', 'review'])('uses the fresh entry type %s and replaces the completed page only once', async (nextPurpose) => {
    vi.useFakeTimers()
    const { api, progress, redirect, answer, reveal } = setup()
    progress.mockResolvedValue({ completed: true, nextPurpose, hasInProgressSession: false, answeredQuestionCount: 10, questionTotal: 10, needsReviewCount: nextPurpose === 'review' ? 2 : 0 })
    api.showCompletion()
    await vi.advanceTimersByTimeAsync(0)
    expect(api.completionActionLabel.value).toBe(nextPurpose === 'review' ? '复习错题 · 2 道题' : '再练一次 · 10 道题')
    const starting = api.practiceAgain()
    await api.practiceAgain()
    await vi.advanceTimersByTimeAsync(180)
    await starting
    expect(redirect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: '/pages/session/index?word=prized&wordbook=toefl' }))
    expect(progress).toHaveBeenCalledTimes(2)
    expect(answer).not.toHaveBeenCalled()
    expect(reveal).not.toHaveBeenCalled()
  })

  it('keeps the completed result when the new entry state cannot be loaded', async () => {
    const { api, progress, redirect } = setup()
    api.showCompletion()
    progress.mockRejectedValue(new Error('Unavailable'))
    await api.practiceAgain()
    expect(api.completionOpen.value).toBe(true)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('does not start another round after an account change while reading entry state', async () => {
    const { api, progress, redirect, medals } = setup()
    let resolve: (value: null) => void = () => {}
    progress.mockImplementation(() => new Promise(done => resolve = done))
    const starting = api.practiceAgain()
    medals.setAccount('account-b')
    resolve(null)
    await starting
    expect(redirect).not.toHaveBeenCalled()
  })

  it.each(['answer', 'reveal'] as const)('leaves final %s feedback visible and opens learning gains only on request', async (method) => {
    const { api, answer, reveal } = setup()
    const session = await createFixtureLearningRepository().getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
    const pending = { ...session.questions![0], position: 1, state: 'pending', selectedAnswer: null }
    api.trainingSession.value = { ...session, completed: false, questionNumber: 1, questions: [pending] }
    const completed = { ...api.trainingSession.value, completed: true, questions: [{ ...pending, state: 'revealed' }] }
    const outcome = { session: completed, reward: null }
    answer.mockResolvedValue(outcome)
    reveal.mockResolvedValue(outcome)

    if (method === 'answer')
      await api.chooseContext('a')
    else
      await api.revealAnswer()

    expect(api.completionOpen.value).toBe(false)
    expect(api.translationsOpen.value).toBe(true)
    await api.nextQuestion()
    expect(api.completionOpen.value).toBe(true)
    expect(api.completionAnimated.value).toBe(true)
    api.closeCompletion()
    expect(api.completionOpen.value).toBe(false)
  })

  it('browses completed answers without replaying completion or submitting new events', async () => {
    const { api, advance, answer, reveal } = setup()
    const session = await createFixtureLearningRepository().getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
    api.wordTrack.value = { word: 'prized', questionTotal: 2 }
    api.trainingSession.value = {
      ...session,
      completed: true,
      questionNumber: 2,
      questionTotal: 2,
      questions: [
        { ...session.questions![0], position: 1, state: 'revealed', selectedAnswer: null },
        { ...session.questions![0], position: 2, state: 'answeredIncorrect', selectedAnswer: { selectedOptionId: 'wrong' } },
      ],
    }
    api.showCompletion()
    api.closeCompletion()
    api.xpGain.value = { id: 'old', amount: 6 }
    api.viewStage.value = 'more-explanation'
    api.previousQuestion()
    expect(api.trainingSession.value.questionNumber).toBe(1)
    expect(api.previousQuestionDisabled.value).toBe(true)
    expect(api.answerMode.value).toBe('revealed')
    expect(api.viewStage.value).toBe('question')
    expect(api.xpGain.value).toBe(null)
    api.previousQuestion()
    expect(api.trainingSession.value.questionNumber).toBe(1)
    await api.nextQuestion()
    expect(api.trainingSession.value.questionNumber).toBe(2)
    expect(api.selectedChoiceId.value).toBe('wrong')
    expect(api.completionOpen.value).toBe(false)
    await api.chooseContext('a')
    await api.revealAnswer()
    await api.nextQuestion()
    expect(api.completionOpen.value).toBe(true)
    expect(api.completionAnimated.value).toBe(false)
    expect(advance).not.toHaveBeenCalled()
    expect(answer).not.toHaveBeenCalled()
    expect(reveal).not.toHaveBeenCalled()
  })

  it('keeps normal next-question actions immediate when goal feedback has no new medal', async () => {
    vi.useFakeTimers()
    const { api, medals, advance } = setup()
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    api.celebrateDailyGoal({ badgesGranted: [], replayed: false, goalReachedByEvent: true, daily: { goalQuestionCount: 10, handledQuestionCount: 10, goalReached: true } })
    advance.mockResolvedValue({ ...api.trainingSession.value, questionNumber: 2 })
    await api.nextQuestion()
    expect(advance).toHaveBeenCalledOnce()
    expect(medals.getSnapshot().open).toBe(false)
  })

  it('finishes daily-goal ring feedback before presenting a mid-session medal', async () => {
    vi.useFakeTimers()
    const { api, medals, advance } = setup()
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    const reward = { badgesGranted: ['firstReviewSession'], replayed: false, goalReachedByEvent: true, daily: { goalQuestionCount: 10, handledQuestionCount: 10, goalReached: true } }
    api.rememberEventOutcome({ session: api.trainingSession.value, reward }, 'account-a')
    api.celebrateDailyGoal(reward)
    advance.mockResolvedValue({ ...api.trainingSession.value, questionNumber: 2 })
    const continuing = api.nextQuestion()
    await vi.advanceTimersByTimeAsync(799)
    expect(medals.getSnapshot().open).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(medals.getSnapshot().open).toBe(true)
    medals.dismiss()
    await vi.advanceTimersByTimeAsync(180)
    await continuing
    expect(advance).toHaveBeenCalledOnce()
  })

  it('shows completion before medals and preserves the requested return until the medal exits', async () => {
    vi.useFakeTimers()
    const { api, medals, navigate } = setup()
    api.rememberEventOutcome({ session: api.trainingSession.value, reward: { badgesGranted: ['firstWordCompletion'], replayed: false } }, 'account-a')
    api.showCompletion()
    expect(medals.getSnapshot().open).toBe(false)
    const returning = api.returnToWordCard()
    expect(api.completionOpen.value).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(180)
    expect(medals.getSnapshot().open).toBe(true)
    medals.dismiss()
    expect(navigate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(180)
    await returning
    expect(navigate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: '/pages/index' }))
  })

  it('waits for an award before advancing an unfinished session, and duplicate continue taps do not advance twice', async () => {
    vi.useFakeTimers()
    const { api, medals, advance } = setup()
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    api.rememberEventOutcome({ session: api.trainingSession.value, reward: { badgesGranted: ['firstReviewSession'], replayed: false } }, 'account-a')
    advance.mockResolvedValue({ ...api.trainingSession.value, questionNumber: 2 })
    const continuing = api.nextQuestion()
    await api.nextQuestion()
    expect(medals.getSnapshot().open).toBe(true)
    expect(advance).not.toHaveBeenCalled()
    medals.dismiss()
    await vi.advanceTimersByTimeAsync(180)
    await continuing
    expect(advance).toHaveBeenCalledOnce()
  })

  it('cancels a deferred return when the account changes during celebration', async () => {
    vi.useFakeTimers()
    const { api, medals, navigate } = setup()
    api.rememberEventOutcome({ session: api.trainingSession.value, reward: { badgesGranted: ['firstWordCompletion'], replayed: false } }, 'account-a')
    api.showCompletion()
    const returning = api.returnToWordCard()
    await vi.advanceTimersByTimeAsync(180)
    medals.setAccount('account-b')
    await returning
    expect(navigate).not.toHaveBeenCalled()
    expect(medals.getSnapshot().badges).toEqual([])
  })

  it('opens over the final answer, then reopens statically without advancing or granting again', async () => {
    const { api, advance } = setup()
    api.showCompletion()
    expect(api.completionOpen.value).toBe(true)
    expect(api.completionAnimated.value).toBe(true)
    expect(api.uiStatus.value).toBe('empty')
    const reward = api.completionReward.value
    api.closeCompletion()
    expect(api.completionOpen.value).toBe(false)
    expect(api.translationsOpen.value).toBe(true)
    expect(api.viewStage.value).toBe('question')
    await api.nextQuestion()
    expect(api.completionOpen.value).toBe(true)
    expect(api.completionAnimated.value).toBe(false)
    expect(api.completionReward.value).toBe(reward)
    expect(advance).not.toHaveBeenCalled()
  })

  it('blocks answer mutations after completion even when the dialog is dismissed', async () => {
    const { api, answer, reveal } = setup()
    api.showCompletion()
    api.closeCompletion()
    await api.chooseContext('b')
    await api.revealAnswer()
    expect(answer).not.toHaveBeenCalled()
    expect(reveal).not.toHaveBeenCalled()
  })

  it('keeps unknown rewards unknown and ignores a late buddy from a departed session', async () => {
    const { api, loadBuddy } = setup()
    let resolveBuddy!: (value: object) => void
    loadBuddy.mockReturnValue(new Promise((resolve) => {
      resolveBuddy = resolve
    }))
    api.completionReward.value = null
    api.showCompletion()
    expect(api.completionSummary.value.facts.some((fact: { key: string }) => fact.key === 'xp' || fact.key === 'points')).toBe(false)
    api.uiStatus.value = 'loading'
    resolveBuddy({ buddyId: 'late-buddy' })
    await Promise.resolve()
    await Promise.resolve()
    expect(api.companionBundle.value).toBeNull()
  })

  it('suspends the open modal in the background and never replays when returning', () => {
    const { api, onHide, onShow } = setup()
    api.showCompletion()
    onHide.forEach(fn => fn())
    expect(api.pageActive.value).toBe(false)
    expect(api.completionAnimated.value).toBe(false)
    onShow.forEach(fn => fn())
    expect(api.pageActive.value).toBe(true)
    expect(api.completionOpen.value).toBe(true)
    expect(api.completionAnimated.value).toBe(false)
    api.closeCompletion()
    onHide.forEach(fn => fn())
    onShow.forEach(fn => fn())
    expect(api.completionOpen.value).toBe(false)
  })
})

describe('three-part practice time at the page boundary', () => {
  it('pauses for background and completion while preserving foreground explanation time', async () => {
    vi.useFakeTimers()
    const plan: GoalPlan = { onboarding: 'completed', targets: { questions: 12, minutes: 15, words: 3 }, enabled: true, date: '2026-10-16', timezone: 'Asia/Shanghai', progress: { questions: 0, seconds: 0, words: 0 }, achievement: null }
    const { api, onShow, onHide, reportTime } = setup(plan)
    api.trainingSession.value = { ...api.trainingSession.value, completed: false }
    await nextTick()
    await vi.advanceTimersByTimeAsync(1000)
    onHide.forEach(fn => fn())
    await vi.advanceTimersByTimeAsync(0)
    expect(reportTime.mock.calls.map(call => call[0].action)).toEqual(['start', 'pause'])
    await vi.advanceTimersByTimeAsync(5000)
    onShow.forEach(fn => fn())
    api.viewStage.value = 'more-explanation'
    await vi.advanceTimersByTimeAsync(2000)
    api.trainingSession.value = { ...api.trainingSession.value, completed: true }
    api.showCompletion()
    await nextTick()
    await vi.advanceTimersByTimeAsync(0)
    expect(reportTime.mock.calls.map(call => call[0].action)).toEqual(['start', 'pause', 'start', 'pause'])
  })
})

it('celebrates only a confirmed new three-part practice achievement once', async () => {
  const plan: GoalPlan = { onboarding: 'completed', targets: { questions: 12, minutes: 15, words: 3 }, enabled: true, date: '2026-10-17', timezone: 'Asia/Shanghai', progress: { questions: 12, seconds: 900, words: 3 }, achievement: null }
  const { api, loadBuddy } = setup(plan)
  api.learningSnapshot.value = { ...api.learningSnapshot.value, goalPlan: { ...plan, achievedByRequest: false, achievement: { at: '2026-10-17T12:00:00Z', reason: 'adjustment' } } }
  expect(loadBuddy).not.toHaveBeenCalled()
  const achieved = { ...plan, achievedByRequest: true, achievement: { at: '2026-10-17T12:01:00Z', reason: 'practice' } }
  api.learningSnapshot.value = { ...api.learningSnapshot.value, goalPlan: achieved }
  expect(api.goalAnnouncement.value).toContain('三项都完成了')
  expect(loadBuddy).toHaveBeenCalledOnce()
  api.learningSnapshot.value = { ...api.learningSnapshot.value, goalPlan: { ...achieved } }
  expect(loadBuddy).toHaveBeenCalledOnce()
})

it('saves the current question and explanation before switching tabs without learning events', async () => {
  const { api, switchTab, cursorStore, answer, advance } = setup()
  const session = await createFixtureLearningRepository().getTrainingSession({ wordbookId: 'toefl', word: 'prized' })
  api.trainingSession.value = { ...session, sessionId: 'resume-session' }
  api.sessionOwner.value = 'account-a'
  api.viewStage.value = 'more-explanation'
  api.navigateFromSession('today')
  api.navigateFromSession('saved')
  expect(switchTab).toHaveBeenCalledTimes(1)
  expect(switchTab.mock.calls[0][0].url).toBe('/pages/today/index')
  expect(cursorStore.read('account-a')).toMatchObject({ sessionId: 'resume-session', explanation: true })
  expect(answer).not.toHaveBeenCalled()
  expect(advance).not.toHaveBeenCalled()
  switchTab.mock.calls[0][0].fail()
  api.navigateFromSession('saved')
  expect(switchTab).toHaveBeenCalledTimes(2)
})
