<script setup lang="ts">
import type { AccountLevel, TodaySummary, TrainingEventReward, TrainingSession } from '@/data/learning'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import type { GoalMomentLine } from '@/domain/daily-goal'
import type { LearningQuestionV1, LearningWordTrack } from '@/domain/learning-content'
import type { ResumeEntry } from '@/domain/resume'
import type { WordCardProgress } from '@/domain/word-card'
import type { WordbookId } from '@/domain/wordbooks'
import type { PrimaryNavId } from '@/types/navigation'
import { useAudioPlayback } from '@/composables/useAudioPlayback'
import { useBadgeCelebrations } from '@/composables/useBadgeCelebrations'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useQuestionReport } from '@/composables/useQuestionReport'
import { useSessionProgressDrawer } from '@/composables/useSessionProgressDrawer'
import { wordCardEntryUrl } from '@/composables/wordCardEntry'
import navigation from '@/config/navigation'
import { useBuddyData } from '@/data/buddy/facade'
import { useLearningData } from '@/data/learning'
import { describeLevelUp } from '@/domain/account-level'
import { resolveBuddyPeekCorner } from '@/domain/buddy/motion'
import { describeGoalMoment, GOAL_MOMENT_STAY_MS, shouldCelebrateDailyGoal } from '@/domain/daily-goal'
import { describeWeekQuestions } from '@/domain/learning-activity'
import { getTrackQuestions } from '@/domain/learning-content'
import { correctAnswerXpGain, questionXpPreviewAmount } from '@/domain/rewards'
import { sessionCursorStore } from '@/domain/session-continuation'
import { projectSessionQuestion } from '@/domain/session-presentation'
import { createForegroundClock, summarizeCompletedSession } from '@/domain/session-summary'
import { DEFAULT_SHARE_PATH, prepareChallengeShare } from '@/domain/share-challenge'
import { describeTodayPlanGoal } from '@/domain/today'
import { getWordCardActionLabel } from '@/domain/word-card'
import { isLockedWord } from '@/domain/wordbook-access'
import { isWordbookId } from '@/domain/wordbooks'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { playHaptic } from '@/services/haptics'
import { createPracticeTimeReporter } from '@/services/practice-time-reporter'
import { showToast } from '@/services/toast'
import { openWordbookUnlock } from '@/services/wordbook-unlock'

definePage({ layout: false })

const pageCanvasStyle = usePageCanvas()

type UiStatus = 'loading' | 'ready' | 'error' | 'empty' | 'updated'
type SessionViewStage = 'question' | 'more-explanation'

const learning = useLearningData()
const audio = useAudioPlayback(() => returnFromRevokedRelease())
const medals = useBadgeCelebrations()
const learningSnapshot = useLearningSnapshot(learning)
const selectedWord = ref('')
const selectedWordbookId = ref<WordbookId>('')
const wordTrack = ref<LearningWordTrack | null>(null)
const trainingSession = ref<TrainingSession | null>(null)
const sessionOwner = ref<string | null>(null)
// ADR 0025: the answer page no longer shows the account total; a correct answer floats its grant once.
const xpGain = ref<{ id: number, amount: number } | null>(null)
// Today's handled questions and goal, as confirmed by the Server with each accepted event.
const todayDaily = computed(() => learningSnapshot.value.growth?.daily ?? null)
// Changes once per crossing of today's goal, so the ring fills and bounces exactly then.
const goalCelebration = ref<number | null>(null)
// The buddy's goal moment: a sibling of the scrolling question, so switching questions keeps it.
const goalMoment = ref<{ id: number, bundle: BuddyBundle, line: GoalMomentLine, corner: 'left' | 'right' } | null>(null)
const goalSpeechShown = ref(false)
// Always rendered and visually hidden, so the reached goal is announced even without a buddy.
const goalAnnouncement = ref('')
// Reward of the event that completed the session; the completion summary shows only these grants.
const completionReward = ref<TrainingEventReward | null>(null)
// The ring only shows today's goal (ADR 0028); the goal itself is set on 今日.
const goalInfoOpen = ref(false)
const goalInfoWordbookTitle = computed(() => (
  learningSnapshot.value.wordbooks.find(item => item.id === selectedWordbookId.value)?.title ?? ''
))
const goalInfoWeek = computed(() => {
  const activity = learningSnapshot.value.overallActivity
  return activity
    ? describeWeekQuestions(activity.days, new Date(`${activity.to}T12:00:00`), todayDaily.value?.goalQuestionCount ?? null)
    : null
})
const practiceMs = ref(0)
const companionBundle = ref<BuddyBundle | null>(null)
const completionOpen = ref(false)
const completionAnimated = ref(false)
const completionProgress = ref<WordCardProgress | null>(null)
const completionProgressLoading = ref(false)
const completionActionLabel = computed(() => completionProgress.value ? getWordCardActionLabel(completionProgress.value) : '再练一次')
const pageActive = ref(true)
const buddies = useBuddyData()
// Practice time counts only while this page is in the foreground, never in the background.
const practiceClock = createForegroundClock()
const goalPlan = computed(() => learningSnapshot.value.goalPlan?.targets ? learningSnapshot.value.goalPlan : null)
const goalPlanOverview = computed(() => goalPlan.value ? describeTodayPlanGoal(goalPlan.value) : null)
const goalTodaySummary = ref<TodaySummary | null>(null)
const goalSummaryLoading = ref(false)
const goalSummaryError = ref(false)
let goalSummaryRequest = 0

async function loadGoalTodaySummary() {
  const request = ++goalSummaryRequest
  const date = goalPlan.value?.date
  goalTodaySummary.value = null
  goalSummaryError.value = false
  goalSummaryLoading.value = true
  try {
    const summary = await learning.getTodaySummary()
    if (request !== goalSummaryRequest)
      return
    if (!summary || summary.date !== date)
      throw new Error('今日统计暂不可用')
    goalTodaySummary.value = summary
  }
  catch {
    if (request === goalSummaryRequest)
      goalSummaryError.value = true
  }
  finally {
    if (request === goalSummaryRequest)
      goalSummaryLoading.value = false
  }
}

watch([() => goalInfoOpen.value, () => pageActive.value, () => medals.getAccountId(), () => goalPlan.value?.date], ([open, active, owner, date]) => {
  ++goalSummaryRequest
  goalTodaySummary.value = null
  goalSummaryLoading.value = false
  goalSummaryError.value = false
  if (open && active && owner && date)
    void loadGoalTodaySummary()
}, { flush: 'sync' })
onUnmounted(() => {
  ++goalSummaryRequest
})
const timeReporter = createPracticeTimeReporter((body, key) => learning.reportPracticeHeartbeat(body, key), reportTimeError)
let timeErrorShown = false
function reportTimeError(error: unknown) {
  if (!pageActive.value)
    return
  if (isReleaseRevoked(error)) {
    timeReporter.dispose()
    returnFromRevokedRelease()
  }
  else if (error && typeof error === 'object' && 'code' in error && (error.code === 'SESSION_TERMINAL' || error.code === 'SESSION_NOT_FOUND')) {
    timeReporter.dispose()
    showToast('练习已失效，请返回后重新进入', 'error')
  }
  else if (!timeErrorShown && error && typeof error === 'object' && 'kind' in error && error.kind !== 'network' && 'code' in error && error.code !== 'PRACTICE_CLOCK_CONFLICT') {
    timeErrorShown = true
    showToast('练习时长暂时无法同步，请稍后重试', 'error')
  }
}
let timeTimer: ReturnType<typeof setInterval> | undefined
const viewStage = ref<SessionViewStage>('question')
const translationsOpen = ref(false)
const skipConfirmOpen = ref(false)
const uiStatus = ref<UiStatus>('loading')
const contentArrivalKey = computed(() => `${trainingSession.value?.sessionId}:${trainingSession.value?.questionNumber}:${viewStage.value}`)
const savingAnswer = ref(false)
const advancingSession = ref(false)
// Shown as selected from the tap until the save settles; the result itself waits for the confirmed event.
const pendingChoiceId = ref<string | null>(null)
// Marks move only for the answer just given, not when an earlier result is shown again.
const resultFresh = ref(false)
const answerAnnouncement = ref('')
interface QuestionBodyRef { measureChoice: (choiceId: string) => Promise<number | null> }
const practiceHeader = ref<{ prepareShift: (distance: number) => Promise<(() => void) | null>, releaseRoom: () => void } | null>(null)
// Both sit inside the keyed content loop, where a template ref is an array.
const questionBody = ref<QuestionBodyRef | QuestionBodyRef[] | null>(null)
const questionProbe = ref<QuestionBodyRef | QuestionBodyRef[] | null>(null)
// While an answer saves, a hidden copy with the translations open tells how far they will push the choice.
const probingTranslations = ref(false)
const savingBookmark = ref(false)
// Shown at once on tap; the server answer replaces it, a failure restores the previous state.
const pendingBookmark = ref<{ word: string, saved: boolean } | null>(null)
const returningToWordCard = ref(false)
let requestedMode: UiStatus | null = null
let requestedWord: string | undefined
let restoreCursor = false
const leavingViaDock = ref(false)
let xpGainTimer: ReturnType<typeof setTimeout> | undefined
let xpGainId = 0
let goalCelebrationId = 0
let goalFeedbackUntil = 0
let goalCelebrationTimer: ReturnType<typeof setTimeout> | undefined
let goalHapticTimer: ReturnType<typeof setTimeout> | undefined
// The ring's bounce: 380ms of filling, then 420ms. Cleared afterwards so a remounted question view
// (e.g. back from 深入解析) never bounces again.
const GOAL_BOUNCE_MS = 800
const GOAL_FILL_MS = 380
// A reveal never waits longer than this for its measurement; without one it simply opens.
const MEASURE_LIMIT_MS = 200
let resolveSkipConfirmation: ((confirmed: boolean) => void) | undefined

function isReleaseRevoked(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'RELEASE_REVOKED'
}

function isAccessRequired(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'WORDBOOK_ACCESS_REQUIRED'
}

function isContentUpdated(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'CONTENT_UPDATED'
}

function showCorrectAnswerXp(outcome: { session: TrainingSession, reward: TrainingEventReward | null }) {
  const amount = correctAnswerXpGain(outcome)
  if (amount === null)
    return
  clearTimeout(xpGainTimer)
  xpGain.value = { id: ++xpGainId, amount }
  xpGainTimer = setTimeout(() => {
    xpGain.value = null
  }, 900)
}

/**
 * ADR 0025: the accepted event that first crosses today's goal fills the ring and lets the current
 * buddy peek from above the action dock with one line. Without a buddy, or when its art fails, the
 * ring alone shows the goal is reached; the moment never blocks the next question.
 */
let lastGoalAchievement = ''
function celebrateDailyGoal(reward: TrainingEventReward | null) {
  if (goalPlan.value) {
    const plan = goalPlan.value
    if (!plan.achievedByRequest || plan.achievement?.reason !== 'practice' || !pageActive.value)
      return
    const identity = `${plan.date}:${plan.achievement.at}`
    if (identity === lastGoalAchievement)
      return
    lastGoalAchievement = identity
  }
  else if (!reward || !shouldCelebrateDailyGoal(reward)) {
    return
  }
  const momentId = ++goalCelebrationId
  const sessionId = trainingSession.value?.sessionId
  goalCelebration.value = momentId
  goalFeedbackUntil = Date.now() + GOAL_BOUNCE_MS
  clearTimeout(goalCelebrationTimer)
  goalCelebrationTimer = setTimeout(() => {
    goalCelebration.value = null
  }, GOAL_BOUNCE_MS)
  clearTimeout(goalHapticTimer)
  goalHapticTimer = setTimeout(() => {
    if (pageActive.value)
      playHaptic('milestone')
  }, GOAL_FILL_MS)
  const line: GoalMomentLine | null = goalPlan.value
    ? { line: '今天的目标，达成啦。', detail: '三项都完成了 · 按你的节奏继续' }
    : reward ? describeGoalMoment(reward.daily) : null
  if (!line)
    return
  goalAnnouncement.value = `${line.line}${line.detail}`
  void buddies.loadCurrentBundle().catch(() => null).then((bundle) => {
    // A later crossing, another session or a page that left the question has moved on.
    if (!bundle || momentId !== goalCelebrationId || uiStatus.value !== 'ready' || trainingSession.value?.sessionId !== sessionId)
      return
    goalSpeechShown.value = false
    goalMoment.value = { id: momentId, bundle, line, corner: resolveBuddyPeekCorner(bundle) }
  })
}

watch(() => learningSnapshot.value.goalPlan, (plan) => {
  if (plan?.targets && plan.achievedByRequest)
    celebrateDailyGoal(null)
}, { flush: 'sync' })

function endGoalMoment() {
  ++goalCelebrationId
  goalMoment.value = null
  goalSpeechShown.value = false
}

function returnFromRevokedRelease() {
  showToast('内容已停用，练习已关闭')
  uni.reLaunch({ url: '/pages/index' })
}

const currentQuestion = computed<LearningQuestionV1 | null>(() => {
  const session = trainingSession.value
  const track = wordTrack.value
  if (!session || !track)
    return null
  return session.questions?.find(item => item.position === session.questionNumber)
    ?? getTrackQuestions(track)[session.questionNumber - 1]
    ?? null
})
const currentQuestionState = computed(() => trainingSession.value?.questions
  ?.find(item => item.position === trainingSession.value?.questionNumber))
// A new question or content view starts at the top, after Vue has replaced its content.
// The practice header starts each question and view from the top (its reset key); answer feedback and
// translation disclosure keep the current reading position.
watch(() => [trainingSession.value?.sessionId, trainingSession.value?.questionNumber, trainingSession.value?.status, uiStatus.value], () => audio.stop(), { flush: 'sync' })
watch(completionOpen, open => open && audio.stop(), { flush: 'sync' })
// ADR 0025: the label shows what a correct answer to this question would grant, as previewed when the
// question first appeared. It stays for the whole question (answering marks it counted today) and
// changes with the next one. The float after a correct answer still uses the confirmed grant.
const xpPreviewByQuestion = ref<Record<string, number | null>>({})
let xpPreviewSessionId: string | undefined
watch(trainingSession, (session) => {
  if (!session)
    return
  if (session.sessionId !== xpPreviewSessionId) {
    xpPreviewSessionId = session.sessionId
    xpPreviewByQuestion.value = {}
  }
  const unseen = session.questions?.filter(item => !(item.questionId in xpPreviewByQuestion.value)) ?? []
  if (unseen.length === 0)
    return
  xpPreviewByQuestion.value = {
    ...xpPreviewByQuestion.value,
    ...Object.fromEntries(unseen.map(item => [item.questionId, questionXpPreviewAmount(item.xpPreview)])),
  }
}, { immediate: true })
const xpPreview = computed(() => {
  const questionId = currentQuestionState.value?.questionId
  return questionId ? xpPreviewByQuestion.value[questionId] ?? null : null
})
const hasAnswer = computed(() => (
  currentQuestionState.value ? currentQuestionState.value.state !== 'pending' : Boolean(trainingSession.value?.answer)
))
const answerMode = computed(() => currentQuestionState.value?.state === 'revealed'
  ? 'revealed'
  : trainingSession.value?.answer?.mode ?? null)
const isMoreExplanation = computed(() => viewStage.value === 'more-explanation')
const question = computed(() => currentQuestion.value
  ? projectSessionQuestion(currentQuestion.value, hasAnswer.value)
  : null)
const questionNumber = computed(() => trainingSession.value?.questionNumber ?? 1)
const previousQuestionDisabled = computed(() => (
  savingAnswer.value || advancingSession.value || skipConfirmOpen.value || completionOpen.value
  || !trainingSession.value?.questions?.some(item => item.position === questionNumber.value - 1)
))
const sessionQuestionTotal = computed(() => trainingSession.value?.questionTotal ?? wordTrack.value?.questionTotal ?? 1)
const atLastQuestion = computed(() => questionNumber.value >= sessionQuestionTotal.value)
const selectedChoiceId = computed(() => {
  if (pendingChoiceId.value !== null)
    return pendingChoiceId.value
  const answer = currentQuestionState.value?.selectedAnswer
  if (answer && 'selectedOptionId' in answer)
    return answer.selectedOptionId
  if (answer && 'value' in answer)
    return String(answer.value)
  return trainingSession.value?.answer?.choiceId ?? null
})
const selectedChoice = computed(() => question.value?.choices.find(choice => (
  choice.id === selectedChoiceId.value
)) ?? null)

const selectedChoiceLabel = computed(() => {
  const selectedIndex = question.value?.choices.findIndex(choice => choice.id === selectedChoiceId.value) ?? -1
  return selectedIndex >= 0 ? String.fromCharCode(65 + selectedIndex) : null
})
const saved = computed(() => pendingBookmark.value?.word === selectedWord.value
  ? pendingBookmark.value.saved
  : learningSnapshot.value.bookmarks.some(bookmark => bookmark.word === selectedWord.value))
const questionProgress = computed(() => wordTrack.value
  ? questionNumber.value / sessionQuestionTotal.value
  : 0)
const correctAnswerLabel = computed(() => {
  const correctIndex = question.value?.choices.findIndex(choice => choice.correct) ?? -1
  return correctIndex >= 0 ? String.fromCharCode(65 + correctIndex) : '—'
})
const correctChoice = computed(() => question.value?.choices.find(choice => choice.correct) ?? null)
// The learner arrived from the word card, so the label names the activity, not the wordbook or its purpose.
const practiceLabel = '语境练习'
// Client ADR 0035: the entry stays available on every view of a question; reports carry the current one.
const questionReport = useQuestionReport({
  submit: input => learning.reportQuestionProblem(input),
  onReported: () => showToast('已收到，感谢反馈', 'success'),
})
const questionReportTarget = computed(() => {
  const sessionId = trainingSession.value?.sessionId
  const questionId = currentQuestionState.value?.questionId
  return sessionId && questionId ? { sessionId, questionId } : null
})
const questionReported = computed(() => questionReport.isReported(questionReportTarget.value))

// 发给朋友 and the capsule's 转发 send the current question, before or after answering (Client ADR 0044 §4).
onShareAppMessage(() => {
  const target = questionReportTarget.value
  const word = wordTrack.value?.word
  if (!target || !word)
    return { path: DEFAULT_SHARE_PATH }
  // WeChat waits up to 3 seconds for the promise; the plain fields are what it sends without it.
  return {
    path: DEFAULT_SHARE_PATH,
    promise: prepareChallengeShare(word, () => learning.issueShareChallenge(target)),
  }
})
const questionReportSubtitle = computed(() => `${wordTrack.value?.word ?? ''} · 第 ${questionNumber.value} 题`)

onUnload(() => {
  clearTimeout(xpGainTimer)
  clearTimeout(goalCelebrationTimer)
  clearTimeout(goalHapticTimer)
})

let pageVisible = true
function syncGoalTime() {
  if (!goalPlan.value)
    return
  const sessionId = trainingSession.value?.sessionId
  if (pageVisible && uiStatus.value === 'ready' && sessionId && !trainingSession.value?.completed && !savingAnswer.value)
    timeReporter.resume(sessionId)
  else
    void timeReporter.pause().catch(() => {})
}
watch(() => [trainingSession.value?.sessionId, trainingSession.value?.completed, goalPlan.value !== null], syncGoalTime)
watch(() => medals.getAccountId(), (owner, previous) => {
  if (previous && owner !== previous)
    timeReporter.dispose()
  if (owner !== previous)
    sessionCursorStore.clear()
})
onMounted(() => {
  void bootstrapApplication().then(() => learning.loadGoalPlan()).catch(() => {})
  timeTimer = setInterval(() => {
    if (goalPlan.value)
      void timeReporter.tick().catch(reportTimeError)
  }, 15000)
})
onUnmounted(() => {
  clearInterval(timeTimer)
  void timeReporter.pause().catch(() => {}).finally(() => timeReporter.dispose())
})

/** The clock runs only while a question is on screen and the page is in the foreground. */
function syncPracticeClock() {
  syncGoalTime()
  if (pageVisible && uiStatus.value === 'ready' && !savingAnswer.value && !trainingSession.value?.completed)
    practiceClock.resume(Date.now())
  else
    practiceClock.pause(Date.now())
}

watch(uiStatus, syncPracticeClock)
watch(savingAnswer, syncPracticeClock)
// The completion page has its own buddy; a goal moment never follows the learner there.
watch(uiStatus, (status) => {
  if (status !== 'ready')
    endGoalMoment()
})

onShow(() => {
  leavingViaDock.value = false
  pageVisible = true
  pageActive.value = true
  syncPracticeClock()
})

onHide(() => {
  rememberCursor()
  pageVisible = false
  pageActive.value = false
  completionAnimated.value = false
  syncPracticeClock()
})

const completionSummary = computed(() => {
  if (!wordTrack.value)
    return null
  const growth = learningSnapshot.value.growth
  return summarizeCompletedSession({
    purpose: trainingSession.value?.purpose ?? 'practice',
    word: wordTrack.value.word,
    questionTotal: sessionQuestionTotal.value,
    foregroundMs: practiceMs.value,
    reward: completionReward.value,
    growth,
  })
})

// The level this session started from, so the old level's bar can fill before the new one shows.
const startingLevel = ref<{ sessionId: string, level: AccountLevel, xpTotal: number } | null>(null)
function rememberStartingLevel() {
  const sessionId = trainingSession.value?.sessionId
  const growth = learningSnapshot.value.growth
  if (sessionId && growth?.level && startingLevel.value?.sessionId !== sessionId)
    startingLevel.value = { sessionId, level: { ...growth.level }, xpTotal: growth.xpTotal }
}
const completionLevelUp = computed(() => describeLevelUp(
  completionReward.value?.sessionLevelUp,
  startingLevel.value?.sessionId === trainingSession.value?.sessionId ? startingLevel.value : null,
  learningSnapshot.value.growth,
))

/** The last seven days are optional: without them the dialog simply leaves the record out. */
function openGoalInfo() {
  goalInfoOpen.value = true
  if (!goalPlan.value)
    learning.getOverallActivity().catch(() => {})
}

function rememberEventOutcome(outcome: { session: TrainingSession, reward: TrainingEventReward | null }, owner: string | null) {
  if (goalPlan.value && !outcome.reward?.goalPlan)
    learning.loadGoalPlan().catch(() => {})
  completionReward.value = outcome.session.completed ? outcome.reward : null
  if (outcome.session.completed) {
    practiceClock.pause(Date.now())
    practiceMs.value = practiceClock.elapsed(Date.now())
  }
  if (owner)
    medals.receiveEvent(owner, outcome.reward)
}

function showCompletion() {
  void loadCompletionProgress()
  if (uiStatus.value === 'empty') {
    completionAnimated.value = false
    completionOpen.value = true
    return
  }
  void timeReporter.pause().catch(() => {})
  practiceClock.pause(Date.now())
  practiceMs.value = practiceClock.elapsed(Date.now())
  uiStatus.value = 'empty'
  viewStage.value = 'question'
  translationsOpen.value = true
  completionAnimated.value = true
  completionOpen.value = true
  goalInfoOpen.value = false
  ++goalCelebrationId
  endGoalMoment()
  clearTimeout(xpGainTimer)
  xpGain.value = null
  const sessionId = trainingSession.value?.sessionId
  // The buddy is optional company: without one, or when it fails, the summary stands alone.
  void buddies.loadCurrentBundle().catch(() => null).then((bundle) => {
    if (uiStatus.value === 'empty' && trainingSession.value?.sessionId === sessionId)
      companionBundle.value = bundle
  })
}

async function loadCompletionProgress() {
  const session = trainingSession.value
  const owner = medals.getAccountId()
  if (!session)
    return
  completionProgressLoading.value = true
  try {
    const progress = await learning.getWordCardProgress({ wordbookId: session.wordbookId, word: session.word })
    if (trainingSession.value?.sessionId === session.sessionId && medals.getAccountId() === owner)
      completionProgress.value = progress
  }
  catch {
    // The same entry is re-read on activation; do not infer review from this round's purpose.
  }
  finally {
    if (trainingSession.value?.sessionId === session.sessionId && medals.getAccountId() === owner)
      completionProgressLoading.value = false
  }
}

onLoad((query) => {
  restoreCursor = query?.continue === '1'
  requestedWord = typeof query?.word === 'string' ? query.word : undefined
  selectedWordbookId.value = isWordbookId(query?.wordbook)
    ? query.wordbook
    : ''
  const mode = query?.mode
  if (mode === 'loading' || mode === 'error' || mode === 'empty') {
    requestedMode = mode
  }

  void loadSession()
})

onBeforeUnmount(() => {
  resolveSkipConfirmation?.(false)
})

function closeCompletion() {
  completionOpen.value = false
  completionAnimated.value = false
  viewStage.value = 'question'
  translationsOpen.value = true
  void medals.presentPending(180)
}

function goBack() {
  if (completionOpen.value) {
    closeCompletion()
    return
  }
  if (isMoreExplanation.value) {
    viewStage.value = 'question'
    return
  }

  uni.navigateBack({
    fail: () => uni.reLaunch({ url: '/pages/index' }),
  })
}

async function returnToWordCard() {
  if (returningToWordCard.value)
    return

  returningToWordCard.value = true
  const afterCompletion = completionOpen.value
  completionOpen.value = false
  if (!await medals.presentPending(afterCompletion ? 180 : 0) || !pageActive.value) {
    returningToWordCard.value = false
    return
  }
  uni.reLaunch({
    url: '/pages/index',
    fail: () => {
      returningToWordCard.value = false
      showToast('暂时无法返回继续选词，请重试', 'error')
    },
  })
}

async function practiceAgain() {
  const session = trainingSession.value
  if (!session || returningToWordCard.value)
    return
  returningToWordCard.value = true
  let navigating = false
  const owner = medals.getAccountId()
  try {
    // Reuse the word-card entry: fresh state, then the normal create/resume path on a fresh page.
    await learning.getWordCardProgress({ wordbookId: session.wordbookId, word: session.word })
    if (owner !== medals.getAccountId() || !pageActive.value)
      return
    completionOpen.value = false
    completionAnimated.value = false
    if (!await medals.presentPending(180) || owner !== medals.getAccountId() || !pageActive.value)
      return
    navigating = true
    uni.redirectTo({
      url: `/pages/session/index?word=${encodeURIComponent(session.word)}&wordbook=${encodeURIComponent(session.wordbookId)}`,
      fail: () => {
        returningToWordCard.value = false
        completionOpen.value = true
        showToast('暂时无法进入练习，请重试', 'error')
      },
    })
  }
  catch {
    if (owner === medals.getAccountId() && pageActive.value)
      showToast('暂时无法进入练习，请重试', 'error')
  }
  finally {
    if (!navigating)
      returningToWordCard.value = false
  }
}

function retry() {
  requestedMode = null
  void loadSession()
}

async function loadSession() {
  uiStatus.value = 'loading'
  completionOpen.value = false
  companionBundle.value = null
  try {
    await bootstrapApplication()
    const loadingOwner = medals.getAccountId()
    if (!selectedWordbookId.value)
      throw new Error('A wordbook is required to start a session')
    learningSnapshot.value = await learning.loadLearning(selectedWordbookId.value)
    // A locked word has no card to practise; its lock prompt is the page that grants access.
    if (requestedWord && isLockedWord(learningSnapshot.value.lockedWords, { wordbookId: selectedWordbookId.value, word: requestedWord })) {
      openWordbookUnlock(selectedWordbookId.value, { replace: true })
      return
    }
    const loadedTrack = learning.getWordTrack({
      wordbookId: selectedWordbookId.value,
      word: requestedWord,
    })
    if (!loadedTrack)
      throw new Error('No frozen learning content is available')

    wordTrack.value = loadedTrack
    selectedWord.value = loadedTrack.word
    selectedWordbookId.value = loadedTrack.wordbookId
    const savedCursor = loadingOwner ? sessionCursorStore.read(loadingOwner) : null
    const sameWord = savedCursor?.wordbookId === selectedWordbookId.value && savedCursor.word === selectedWord.value
    trainingSession.value = await learning.startSession({
      wordbookId: selectedWordbookId.value,
      word: selectedWord.value,
      ...(restoreCursor ? { resumeOnly: true, resumeSessionId: sameWord ? savedCursor?.sessionId : undefined } : {}),
    })
    if (loadingOwner !== medals.getAccountId())
      return
    sessionOwner.value = loadingOwner
    const accountId = medals.getAccountId()
    const cursor = restoreCursor && accountId ? sessionCursorStore.restore(accountId, trainingSession.value) : null
    if (cursor) {
      trainingSession.value = learning.viewSessionQuestion(cursor.position)
      viewStage.value = cursor.explanation ? 'more-explanation' : 'question'
      translationsOpen.value = cursor.translations
    }
    // Growth is a side read for today's count and the completion summary; without it both stay quiet.
    if (!learning.getSnapshot().growthReady)
      learning.loadGrowth().catch(() => {})
    if (requestedMode === 'empty') {
      showCompletion()
      return
    }
    uiStatus.value = requestedMode ?? 'ready'
  }
  catch (error) {
    if (restoreCursor)
      sessionCursorStore.clear()
    if (isReleaseRevoked(error)) {
      returnFromRevokedRelease()
      return
    }
    if (isAccessRequired(error)) {
      openWordbookUnlock(selectedWordbookId.value, { replace: true })
      return
    }
    if (isContentUpdated(error)) {
      trainingSession.value = null
      uiStatus.value = 'updated'
      return
    }
    uiStatus.value = 'error'
  }
}

async function chooseContext(choiceId: string) {
  if (uiStatus.value !== 'ready' || hasAnswer.value || savingAnswer.value || advancingSession.value || !question.value)
    return

  savingAnswer.value = true
  pendingChoiceId.value = choiceId
  answerAnnouncement.value = ''
  probingTranslations.value = !translationsOpen.value
  rememberStartingLevel()
  await timeReporter.pause().catch(reportTimeError)
  const awardOwner = medals.getAccountId()
  try {
    const outcome = await learning.answerSession(
      question.value.questionType === 'true-false.v1'
        ? { value: choiceId === 'true' }
        : { choiceId },
    )
    pendingChoiceId.value = null
    trainingSession.value = outcome.session
    rememberEventOutcome(outcome, awardOwner)
    showCorrectAnswerXp(outcome)
    const answered = outcome.session.questions?.find(item => item.position === outcome.session.questionNumber)
    if (outcome.reward && !outcome.reward.replayed && (answered?.state === 'answeredCorrect' || answered?.state === 'answeredIncorrect')) {
      const correct = answered.state === 'answeredCorrect'
      const answerLabel = question.value?.questionType === 'true-false.v1'
        ? correctChoice.value?.label
        : `${correctAnswerLabel.value} ${correctChoice.value?.label ?? ''}`
      resultFresh.value = true
      answerAnnouncement.value = correct ? '答对了' : `答错了，正确答案：${answerLabel}`
      playHaptic(correct ? 'correct' : 'incorrect')
    }
    celebrateDailyGoal(outcome.reward)
    await openTranslationsInPlace(choiceId)
  }
  catch (error) {
    if (isReleaseRevoked(error)) {
      returnFromRevokedRelease()
      return
    }
    if (isContentUpdated(error)) {
      trainingSession.value = null
      uiStatus.value = 'updated'
      return
    }
    showToast('答案没有保存，请重试', 'error')
  }
  finally {
    pendingChoiceId.value = null
    probingTranslations.value = false
    savingAnswer.value = false
    syncGoalTime()
  }
}

function measureChoice(target: QuestionBodyRef | QuestionBodyRef[] | null, choiceId: string) {
  const body = Array.isArray(target) ? target[0] : target
  return body ? body.measureChoice(choiceId) : Promise.resolve(null)
}

/** Opens the translations under their text while the choice just tapped keeps its place on screen. */
async function openTranslationsInPlace(choiceId: string) {
  if (translationsOpen.value)
    return
  const prepare = async () => {
    const [before, after] = await Promise.all([measureChoice(questionBody.value, choiceId), measureChoice(questionProbe.value, choiceId)])
    const distance = before === null || after === null ? 0 : Math.round(after - before)
    return distance > 0 && practiceHeader.value ? practiceHeader.value.prepareShift(distance) : null
  }
  const shift = await Promise.race([
    prepare().catch(() => null),
    new Promise<null>(resolve => setTimeout(resolve, MEASURE_LIMIT_MS, null)),
  ])
  // The learner may have opened them by hand meanwhile.
  if (translationsOpen.value)
    return
  shift?.()
  translationsOpen.value = true
}

async function revealAnswer() {
  if (uiStatus.value !== 'ready' || hasAnswer.value || savingAnswer.value || advancingSession.value)
    return

  savingAnswer.value = true
  rememberStartingLevel()
  await timeReporter.pause().catch(reportTimeError)
  const awardOwner = medals.getAccountId()
  try {
    const outcome = await learning.revealSessionAnswer()
    trainingSession.value = outcome.session
    rememberEventOutcome(outcome, awardOwner)
    celebrateDailyGoal(outcome.reward)
    await setTranslationsVisible(true)
  }
  catch (error) {
    if (isReleaseRevoked(error)) {
      returnFromRevokedRelease()
      return
    }
    if (isContentUpdated(error)) {
      trainingSession.value = null
      uiStatus.value = 'updated'
      return
    }
    showToast('答案没有载入，请重试', 'error')
  }
  finally {
    savingAnswer.value = false
    syncGoalTime()
  }
}

function resetQuestionView() {
  clearTimeout(xpGainTimer)
  xpGain.value = null
  resultFresh.value = false
  answerAnnouncement.value = ''
  viewStage.value = 'question'
  translationsOpen.value = hasAnswer.value
}

function previousQuestion() {
  if (previousQuestionDisabled.value)
    return
  trainingSession.value = learning.viewSessionQuestion(questionNumber.value - 1)
  resetQuestionView()
}

async function nextQuestion() {
  if (savingAnswer.value || advancingSession.value)
    return
  if (trainingSession.value?.completed && atLastQuestion.value) {
    showCompletion()
    return
  }
  if (uiStatus.value === 'empty') {
    if (!atLastQuestion.value) {
      trainingSession.value = learning.viewSessionQuestion(questionNumber.value + 1)
      resetQuestionView()
      return
    }
    showCompletion()
    return
  }

  advancingSession.value = true
  try {
    if (!trainingSession.value?.completed && medals.hasPending()) {
      const owner = medals.getAccountId()
      const remaining = Math.max(0, goalFeedbackUntil - Date.now())
      if (remaining > 0)
        await new Promise(resolve => setTimeout(resolve, remaining))
      if (owner !== medals.getAccountId() || !pageActive.value)
        return
      endGoalMoment()
      if (!await medals.presentPending() || !pageActive.value)
        return
    }
    if (!hasAnswer.value && !await confirmSkipCurrentQuestion())
      return

    const nextSession = await learning.advanceSession()
    trainingSession.value = nextSession
    resetQuestionView()
    if (nextSession.completed && atLastQuestion.value) {
      showCompletion()
    }
  }
  catch (error) {
    if (isReleaseRevoked(error)) {
      returnFromRevokedRelease()
      return
    }
    if (isContentUpdated(error)) {
      trainingSession.value = null
      uiStatus.value = 'updated'
      return
    }
    showToast('学习进度没有保存，请重试', 'error')
  }
  finally {
    advancingSession.value = false
  }
}

function confirmSkipCurrentQuestion(): Promise<boolean> {
  skipConfirmOpen.value = true
  return new Promise((resolve) => {
    resolveSkipConfirmation = resolve
  })
}

function closeSkipConfirmation() {
  skipConfirmOpen.value = false
  resolveSkipConfirmation?.(false)
  resolveSkipConfirmation = undefined
}

function confirmSkip() {
  skipConfirmOpen.value = false
  resolveSkipConfirmation?.(true)
  resolveSkipConfirmation = undefined
}

function showMoreExplanation() {
  if (!hasAnswer.value)
    return
  resultFresh.value = false
  viewStage.value = 'more-explanation'
}

function toggleTranslations() {
  void setTranslationsVisible(!translationsOpen.value)
}

async function setTranslationsVisible(visible: boolean) {
  if (!visible)
    practiceHeader.value?.releaseRoom()
  translationsOpen.value = visible
}

function backToAnswerComparison() {
  viewStage.value = 'question'
  translationsOpen.value = true
}

function handleDockSecondaryAction() {
  if (isMoreExplanation.value) {
    backToAnswerComparison()
    return
  }

  if (hasAnswer.value) {
    showMoreExplanation()
    return
  }

  void revealAnswer()
}

async function toggleSaved() {
  if (savingBookmark.value || !wordTrack.value)
    return

  const word = selectedWord.value
  pendingBookmark.value = { word, saved: !saved.value }
  savingBookmark.value = true
  try {
    learningSnapshot.value = await learning.toggleBookmark({
      wordbookId: selectedWordbookId.value,
      word,
    })
  }
  catch {
    showToast('收藏状态没有保存，请重试', 'error')
  }
  finally {
    pendingBookmark.value = null
    savingBookmark.value = false
  }
}
function rememberCursor() {
  const owner = medals.getAccountId()
  if (owner && owner === sessionOwner.value && trainingSession.value)
    sessionCursorStore.save(owner, trainingSession.value, isMoreExplanation.value, translationsOpen.value)
}

// Client ADR 0042: the centre of the dock opens the progress drawer here, over the question.
const progress = useSessionProgressDrawer({ learning, owner: sessionOwner, session: trainingSession })
const dockRef = ref<{ closeMenu: () => void } | null>(null)
onHide(() => progress.close())
const progressDrawerHeight = ref(520)
try {
  progressDrawerHeight.value = Math.round(uni.getWindowInfo().windowHeight * 0.62)
}
catch {}

/** Another unfinished group: its progress is already saved, this one's too. */
function switchToEntry(entry: ResumeEntry) {
  if (savingAnswer.value || advancingSession.value || leavingViaDock.value)
    return
  rememberCursor()
  leavingViaDock.value = true
  uni.redirectTo({
    url: wordCardEntryUrl({ word: entry.word, wordbookId: entry.wordbookId, availability: 'available' }),
    fail: () => {
      leavingViaDock.value = false
      showToast('暂时无法切换练习，请重试', 'error')
    },
  })
}

/** Tapping the question while the menu is up goes back to the answer bar. */
function onContentTap() {
  if (!progress.open.value)
    dockRef.value?.closeMenu()
}

function navigateFromSession(id: PrimaryNavId) {
  if (savingAnswer.value || advancingSession.value || leavingViaDock.value)
    return
  const destination = navigation.find(item => item.id === id)
  if (!destination)
    return
  rememberCursor()
  leavingViaDock.value = true
  const options = {
    url: destination.path,
    fail: () => {
      leavingViaDock.value = false
      showToast('暂时无法切换页面，请重试', 'error')
    },
  }
  // #ifdef MP-WEIXIN
  uni.switchTab(options)
  // #endif
  // #ifndef MP-WEIXIN
  uni.reLaunch(options)
  // #endif
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell>
    <view class="session-page relative min-h-screen bg-ctxa-canvas text-ctxa-ink">
      <view :aria-hidden="completionOpen ? true : undefined">
        <!-- The loading view uses the practice header itself, so the placeholders sit in the final rows and back works. -->
        <CtxaPracticeHeader
          v-if="uiStatus === 'loading'"
          loading
          word=""
          :phonetics="{ us: '', uk: '' }"
          :audio="{ id: null, status: 'idle' }"
          reset-key="loading"
          @back="goBack"
        >
          <view class="px-[20px]" :aria-label="`${practiceLabel}加载中`">
            <view class="h-[20px] flex items-center gap-ctxa-3">
              <view class="skeleton h-[12px] w-[34%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
              <view class="h-[3px] flex-1 rounded-ctxa-round bg-ctxa-line-strong" />
            </view>
            <view class="mt-ctxa-2 min-h-[44px] flex items-center">
              <view class="skeleton h-[12px] w-[38%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
            </view>
            <view class="skeleton h-[150px] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
            <view class="skeleton mt-ctxa-6 h-[38px] w-[86%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
            <view v-for="item in 4" :key="item" class="skeleton mt-ctxa-2 h-[56px] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
          </view>
        </CtxaPracticeHeader>

        <template v-else-if="uiStatus === 'error'">
          <view class="ctxa-page-enter state-page min-h-screen flex flex-col items-center justify-center px-[20px] pb-[calc(28px+env(safe-area-inset-bottom))] pt-[calc(24px+env(safe-area-inset-top))] text-center">
            <text class="state-title block text-[23px] text-ctxa-ink font-700 tracking-[-0.03em]">
              练习没有载入
            </text>
            <text class="state-copy mt-[11px] block max-w-[300px] text-[16px] text-ctxa-ink-secondary leading-[1.65]">
              学习进度不受影响。
            </text>
            <view class="state-actions mt-[30px] w-full">
              <CtxaButton @click="retry">
                重新载入
              </CtxaButton>
              <CtxaButton variant="quiet" @click="goBack">
                返回词卡
              </CtxaButton>
            </view>
          </view>
        </template>

        <template v-else-if="uiStatus === 'updated'">
          <view class="state-page ctxa-page-enter min-h-screen flex flex-col items-center justify-center px-[20px] pb-[calc(28px+env(safe-area-inset-bottom))] pt-[calc(24px+env(safe-area-inset-top))] text-center">
            <text class="state-title block text-[23px] text-ctxa-ink font-700 tracking-[-0.03em]">
              内容已更新
            </text>
            <text class="state-copy mt-[11px] block max-w-[300px] text-[16px] text-ctxa-ink-secondary leading-[1.65]">
              旧题已停止展示，学习进度不受影响。
            </text>
            <view class="state-actions mt-[30px] w-full">
              <CtxaButton @click="retry">
                载入新内容
              </CtxaButton>
              <CtxaButton variant="quiet" @click="returnToWordCard">
                返回继续选词
              </CtxaButton>
            </view>
          </view>
        </template>

        <CtxaPracticeHeader
          v-else-if="wordTrack && question"
          ref="practiceHeader"
          :word="wordTrack.word"
          :phonetics="wordTrack.phonetics"
          :audio="{ id: audio.state.id, status: audio.state.status }"
          :reset-key="contentArrivalKey"
          @back="goBack"
          @play="audio.play($event)"
        >
          <template #actions>
            <!-- WeChat wraps slot content in a block view, so the row needs its own flex container.
                 20px glyphs on a 32px pitch: the 44px hit areas overlap and the glyphs sit 12px apart. -->
            <view class="session-header-actions flex items-center">
              <!-- #ifdef MP-WEIXIN -->
              <button
                v-if="questionReportTarget"
                class="session-header-action my-0 ml-0 mr-[-12px] h-[44px] w-[44px] flex items-center justify-center border-0 bg-transparent p-0 text-[20px] text-[var(--ctxa-nav-ink-muted)] leading-none"
                open-type="share"
                aria-label="发给朋友"
              >
                <view class="i-hugeicons-link-forward" aria-hidden="true" />
              </button>
              <!-- #endif -->
              <view
                v-if="questionReportTarget"
                class="session-header-action h-[44px] w-[44px] flex items-center justify-center text-[20px]"
                :class="questionReported ? 'session-header-action--done text-ctxa-accent-strong' : 'text-[var(--ctxa-nav-ink-muted)]'"
                role="button"
                :tabindex="questionReported ? -1 : 0"
                :aria-label="questionReported ? '本题已反馈' : '反馈这道题'"
                :aria-disabled="questionReported ? 'true' : undefined"
                @tap="questionReport.openFor(questionReportTarget)"
              >
                <view class="i-ph-chat-circle-text" aria-hidden="true" />
              </view>
            </view>
          </template>
          <!-- A keyed loop replaces the native WeChat content node on each question/view change. -->
          <view v-for="arrivalKey in [contentArrivalKey]" :key="arrivalKey" class="session-content-entry" data-page-motion data-animation-controller="true" @tap="onContentTap">
            <view v-if="viewStage === 'question'" class="exam-page min-h-screen px-[20px] pb-[calc(118px+env(safe-area-inset-bottom))]">
              <!-- The row keeps the text height; the 44px goal ring hit area overflows it instead of padding it. -->
              <view class="exam-status relative h-[20px] flex items-center gap-ctxa-3 text-[13px] text-ctxa-ink-tertiary" data-animate style="--stagger: 0">
                <text>当前词题组 · {{ questionNumber }} / {{ sessionQuestionTotal }}</text>
                <view class="exam-status__progress h-[3px] flex-1 overflow-hidden rounded-ctxa-round bg-ctxa-line-strong">
                  <view :style="{ transform: `scaleX(${questionProgress})` }" />
                </view>
                <view
                  class="exam-status__xp [font-variant-numeric:tabular-nums] pointer-events-none"
                  :class="xpPreview !== null ? 'exam-status__xp--preview relative flex-none text-ctxa-ink-secondary' : 'absolute bottom-full right-0 mb-[2px]'"
                  aria-live="polite"
                  :aria-label="xpGain ? `答对，获得 ${xpGain.amount} XP` : xpPreview !== null ? `本题答对可得 ${xpPreview} XP` : undefined"
                >
                  <text v-if="xpPreview !== null" aria-hidden="true">
                    +{{ xpPreview }} XP
                  </text>
                  <text v-if="xpGain" :key="xpGain.id" class="exam-status__xp-gain pointer-events-none block whitespace-nowrap text-ctxa-accent-strong font-600" aria-hidden="true">
                    +{{ xpGain.amount }} XP
                  </text>
                </view>
                <view v-if="goalPlan?.enabled && goalPlanOverview" class="min-h-[44px] min-w-[44px] flex items-center justify-center" role="button" tabindex="0" :aria-label="`${goalPlanOverview.label}，查看进度`" @tap="openGoalInfo">
                  <CtxaGoalRing :ratio="goalPlanOverview.percentage / 100" :reached="goalPlanOverview.state === 'reached'" :size="20" :stroke="2.5" :celebrate="goalCelebration" />
                </view>
                <CtxaDailyGoal
                  v-else-if="!goalPlan && todayDaily"
                  :daily="todayDaily"
                  :celebrate="goalCelebration"
                  @open="openGoalInfo"
                />
              </view>
              <view class="relative" data-animate style="--stagger: 1">
                <CtxaQuestionBody
                  ref="questionBody"
                  :question="question"
                  :source-label="`${practiceLabel} · ${question.source}`"
                  :translations-open="translationsOpen"
                  :selected-choice-id="selectedChoiceId"
                  :answered="hasAnswer"
                  :revealed="answerMode === 'revealed'"
                  :disabled="hasAnswer || savingAnswer || advancingSession"
                  :audio-id="currentQuestionState?.context.audioAssetId ?? null"
                  :audio="{ id: audio.state.id, status: audio.state.status }"
                  :animate-result="resultFresh"
                  @choose="chooseContext"
                  @toggle-translations="toggleTranslations"
                  @play="audio.play($event)"
                />
                <view v-if="probingTranslations" class="pointer-events-none invisible absolute left-0 right-0 top-0 h-0 overflow-hidden" aria-hidden="true">
                  <CtxaQuestionBody
                    ref="questionProbe"
                    :question="question"
                    :source-label="`${practiceLabel} · ${question.source}`"
                    translations-open
                    :selected-choice-id="null"
                    :answered="false"
                    disabled
                    :audio-id="currentQuestionState?.context.audioAssetId ?? null"
                    :audio="{ id: null, status: 'idle' }"
                  />
                </view>
              </view>
            </view>
            <view v-else class="explanation-page min-h-screen px-[20px] pb-[calc(118px+env(safe-area-inset-bottom))]" data-animate style="--stagger: 0">
              <text class="explanation-page__title mb-ctxa-5 block text-[23px] text-ctxa-ink font-700 leading-[1.25] tracking-[-0.02em]">
                深入解析
              </text>
              <view class="analysis-recap mb-[18px] border border-ctxa-line rounded-ctxa-sm border-solid bg-ctxa-surface p-ctxa-4">
                <text class="analysis-recap__eyebrow block text-[12px] text-ctxa-accent-strong font-700 tracking-[0.08em]">
                  本题回顾
                </text>
                <text class="analysis-recap__question mt-ctxa-2 block text-[16px] text-ctxa-ink font-700 leading-[1.55]">
                  {{ question.prompt }}
                </text>
                <text v-if="answerMode === 'revealed'" class="analysis-recap__result mt-ctxa-2 block text-[14px] text-ctxa-ink-secondary leading-[1.55]">
                  学习结果：已查看答案，已标记为需复习
                </text>
                <text v-else-if="selectedChoice && selectedChoiceLabel" class="analysis-recap__result mt-ctxa-2 block text-[14px] text-ctxa-ink-secondary leading-[1.55]">
                  你的选择：{{ question.questionType === 'true-false.v1' ? selectedChoice.label : `${selectedChoiceLabel} ${selectedChoice.label}` }}
                </text>
                <text v-if="correctChoice" class="analysis-recap__answer mt-ctxa-2 block text-[14px] text-ctxa-positive font-700 leading-[1.55]">
                  正确答案：{{ question.questionType === 'true-false.v1' ? correctChoice.label : `${correctAnswerLabel} ${correctChoice.label}` }}
                </text>
              </view>

              <CtxaQuestionExplanation :question="question" />
            </view>
          </view>
        </CtxaPracticeHeader>

        <CtxaProgressDrawer
          v-if="(uiStatus === 'ready' || uiStatus === 'empty') && wordTrack && question"
          :open="progress.open.value"
          :height="progressDrawerHeight"
          :sections="progress.sections.value"
          :current="progress.current.value"
          :loading="progress.loading.value"
          :failed="progress.failed.value"
          :now="progress.now.value"
          scrim
          @select="switchToEntry"
          @close="progress.close"
          @retry="progress.load"
        />

        <CtxaFloatingDock
          v-if="(uiStatus === 'ready' || uiStatus === 'empty') && wordTrack && question && pageActive"
          ref="dockRef"
          active="learn"
          session
          :progress-open="progress.open.value"
          :progress-count="progress.count.value"
          :previous-disabled="previousQuestionDisabled"
          :busy="savingAnswer || advancingSession || leavingViaDock"
          :showing-explanation="isMoreExplanation"
          :secondary-label="viewStage === 'more-explanation' ? '返回本题' : hasAnswer ? '深入解析' : '查看答案'"
          :next-label="(trainingSession?.completed || uiStatus === 'empty') && atLastQuestion ? '查看学习收获' : '下一道题'"
          :saved="saved"
          :bookmark-busy="savingBookmark"
          @previous="previousQuestion"
          @secondary="handleDockSecondaryAction"
          @next="nextQuestion"
          @bookmark="toggleSaved"
          @navigate="navigateFromSession"
          @progress="progress.toggle"
        />

        <view class="sr-only" aria-live="polite">
          {{ goalAnnouncement }}
        </view>
        <view class="sr-only" aria-live="polite">
          {{ answerAnnouncement }}
        </view>

        <template v-if="goalMoment && uiStatus === 'ready'">
          <view
            v-if="goalSpeechShown"
            class="session-goal-speech pointer-events-none fixed bottom-[calc(var(--session-dock-top)_+_132px)] left-0 right-0 z-18 mx-auto my-0 box-border max-w-[440px] w-full flex px-ctxa-4 py-0"
            :class="{ 'justify-end': goalMoment.corner === 'right' }"
            aria-hidden="true"
          >
            <view class="session-goal-speech__bubble [box-shadow:var(--ctxa-shadow-card-soft)] max-w-[240px] flex flex-col gap-ctxa-1 border border-ctxa-line rounded-ctxa-sm border-solid bg-ctxa-surface px-ctxa-3 py-[10px]">
              <text class="session-goal-speech__line text-[16px] text-ctxa-ink font-700 leading-[1.5]">
                {{ goalMoment.line.line }}
              </text>
              <text class="session-goal-speech__detail [font-variant-numeric:tabular-nums] text-[13px] text-ctxa-ink-secondary leading-[1.4]">
                {{ goalMoment.line.detail }}
              </text>
            </view>
          </view>
          <CtxaBuddyPeek
            :key="goalMoment.id"
            :bundle="goalMoment.bundle"
            overlay
            overlay-bottom="var(--session-dock-top)"
            :size="128"
            :leave-after="GOAL_MOMENT_STAY_MS"
            :active="pageActive"
            :interactive="false"
            :idle="false"
            @shown="goalSpeechShown = true"
            @left="endGoalMoment"
            @failed="endGoalMoment"
          />
        </template>
      </view>
      <CtxaSessionCompletionDialog
        v-if="completionSummary"
        :open="completionOpen && pageActive"
        :word="selectedWord"
        :summary="completionSummary"
        :bundle="companionBundle"
        :animated="completionAnimated"
        :returning="returningToWordCard"
        :next-label="completionActionLabel"
        :next-loading="completionProgressLoading"
        :level-up="completionLevelUp"
        @close="closeCompletion"
        @return="returnToWordCard"
        @again="practiceAgain"
      />

      <CtxaConfirmDialog
        :open="skipConfirmOpen"
        title="跳过这道题？"
        description="跳过后，这道题仍未完成，也不会加入复习。"
        confirm-text="跳过"
        cancel-text="继续作答"
        @close="closeSkipConfirmation"
        @confirm="confirmSkip"
      />

      <CtxaQuestionReportSheet
        :open="questionReport.open.value && pageActive"
        :subtitle="questionReportSubtitle"
        :category="questionReport.category.value"
        :note="questionReport.note.value"
        :note-length="questionReport.noteLength.value"
        :note-required="questionReport.noteRequired.value"
        :submitting="questionReport.submitting.value"
        :failure="questionReport.failure.value"
        :can-submit="questionReport.canSubmit.value"
        @close="questionReport.close"
        @choose="questionReport.chooseCategory"
        @note="questionReport.setNote"
        @submit="questionReport.submit"
      />

      <CtxaDialog v-if="goalPlan" :open="goalInfoOpen && pageActive" title="今日目标" heading="今日目标" @close="goalInfoOpen = false">
        <CtxaGoalPlanProgress :plan="goalPlan" :open="goalInfoOpen && pageActive" :summary="goalTodaySummary" :summary-loading="goalSummaryLoading" :summary-error="goalSummaryError" @retry="loadGoalTodaySummary" />
      </CtxaDialog>
      <CtxaGoalInfoDialog
        v-else
        :open="goalInfoOpen && pageActive"
        :daily="todayDaily"
        :wordbook-title="goalInfoWordbookTitle"
        :week="goalInfoWeek"
        @close="goalInfoOpen = false"
      />
    </view>
  </CtxaAppShell>
</template>

<style scoped>
/* Scoped CSS is reserved for state selectors, pseudo-elements, motion and platform-specific geometry. */
@media (prefers-reduced-motion: reduce) {
  .session-content-entry[data-page-motion] [data-animate] {
    animation: none;
  }
}

.session-page {
  /* Floating shell plus bottom gap and host safe area. */
  --session-dock-top: calc(72px + env(safe-area-inset-bottom));
}

.session-header-action {
  transition: color 180ms ease, transform 180ms var(--ctxa-ease);
}

.session-header-action:active {
  transform: scale(0.94);
}

.session-header-action--done:active {
  transform: none;
}

/* With a preview the anchor is the label at the row end, and the cue floats above it. */
.exam-status__xp--preview .exam-status__xp-gain {
  position: absolute;
  right: 0;
  bottom: 100%;
  margin-bottom: 2px;
}

/* A short local cue above the progress row; it never covers the question or blocks the next tap. */
.exam-status__xp-gain {
  animation: session-xp-gain 900ms var(--ctxa-ease) both;
}

@keyframes session-xp-gain {
  0% { opacity: 0; transform: translateY(4px); }
  20% { opacity: 1; transform: translateY(0); }
  70% { opacity: 1; transform: translateY(-6px); }
  100% { opacity: 0; transform: translateY(-10px); }
}

/* Reduced motion: the float is not played at all; the live region still announces the grant. */
@media (prefers-reduced-motion: reduce) {
  .exam-status__xp-gain {
    display: none;
  }
}

.exam-status__progress > view {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--ctxa-accent);
  transform-origin: left center;
  transition: transform 260ms var(--ctxa-ease);
}

/* #ifdef H5 */
.session-previous:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: 2px;
}
/* #endif */

/* The buddy's line when today's goal is crossed: pinned above its peek, never intercepting taps.
   It arrives once the buddy has landed and leaves just before it retreats. */

.session-goal-speech__bubble {
  animation: session-goal-speech 6400ms linear both;
}

@keyframes session-goal-speech {
  0%, 40% { opacity: 0; transform: translateY(4px); }
  44%, 90% { opacity: 1; transform: none; }
  94%, 100% { opacity: 0; }
}

/* Reduced motion: the line shows for the whole stay and leaves with the buddy. */
@media (prefers-reduced-motion: reduce) {
  .session-goal-speech__bubble {
    animation: none;
  }
}

.skeleton {
  background-image: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  background-repeat: no-repeat;
  background-size: 180px 100%;
  animation: skeleton-shimmer 1.4s ease-in-out infinite;
}

@keyframes skeleton-shimmer {
  from { background-position: -180px 0; }
  to { background-position: calc(100% + 180px) 0; }
}

/* #ifdef H5 */
@media (min-width: 481px) {
  .session-page {
    --session-dock-top: calc(72px + env(safe-area-inset-bottom));
  }
}
/* #endif */
</style>
