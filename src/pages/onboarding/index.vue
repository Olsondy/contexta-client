<script setup lang="ts">
import type { BuddyBundle } from '@/domain/buddy/manifest'
import type { WordbookPresence } from '@/domain/first-run'
import type { GoalAnswers } from '@/domain/goal-plan'
import { onPageScroll, onShow, onUnload } from '@dcloudio/uni-app'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import CtxaAppShell from '@/components/ctxa/AppShell.vue'
import CtxaBuddyPeek from '@/components/ctxa/BuddyPeek.vue'
import CtxaButton from '@/components/ctxa/Button.vue'
import CtxaGoalRing from '@/components/ctxa/GoalRing.vue'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useBuddyData } from '@/data/buddy/facade'
import { useLearningData } from '@/data/learning'
import { DAILY_GOAL_PRESETS } from '@/domain/daily-goal'
import { decideAfterOnboarding, wordbookPresence } from '@/domain/first-run'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { FIRST_WORDBOOK_URL, leaveGoalOnboardingIncomplete, markOnboardingSeen } from '@/services/first-run-entry'
import { createGoalAnswerDraft } from '@/services/goal-answer-draft'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false, style: { navigationBarTitleText: '开始使用' } })

const pageCanvasStyle = usePageCanvas()

// First-run onboarding as a stack of cards (ADR 0025): daily goal, then meeting the buddy, then a
// hand-off to the first wordbook choice. Answering a card folds it into a pill at the top and raises
// the next one. The legacy goal can be skipped. With the goal-plan capability (ADR 0031), the
// required questionnaire comes first. There is one free buddy (ADR 0040), so its card introduces it
// with a single continue button instead of offering a choice.
type Step = 0 | 1 | 2

const account = useAccountStore()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))
const buddies = useBuddyData()
const learning = useLearningData()
const learningSnapshot = useLearningSnapshot(learning)
const goalPlan = computed(() => learningSnapshot.value.goalPlan)
const answers = ref<Partial<GoalAnswers>>({})
const goalLoading = ref(!learning.getSnapshot().goalPlanReady)
let draftOwner = ''
const snapshot = ref(buddies.getSnapshot())
// The buddy this account meets: its current one, else the free buddy the Server grants by default.
const meetBuddy = computed(() => {
  const { catalog, state } = snapshot.value
  return catalog.find(item => item.id === state?.currentBuddyId)
    ?? catalog.find(item => item.acquisition === 'free' && item.available)
    ?? null
})
const meetBundle = ref<BuddyBundle | null>(null)
const meetFailed = ref(false)
const step = ref<Step>(0)
const savedGoal = ref<number | null>(null)
// The goal the account had before onboarding; skipping restores it rather than keeping a draft.
const initialGoal = ref<number | null>(null)
const goalDraft = ref<number | null>(null)
const goalSet = ref(false)
const wordbook = ref<WordbookPresence>('unknown')
const buddiesLoading = ref(false)
const buddiesError = ref('')
// A neutral window while the buddy loads; the image icon only marks art that failed.
const meetState = computed<'ready' | 'waiting' | 'failed'>(() => {
  if (meetBundle.value && !meetFailed.value && meetBundle.value.buddyId === meetBuddy.value?.id)
    return 'ready'
  return buddiesLoading.value ? 'waiting' : 'failed'
})
const goalError = ref('')
const busy = ref(false)
const active = ref(false)
let stop: (() => void) | undefined
// The saved targets stay in view, then fold into the pill. It shows a stored result, not a
// generating wait, and has no confirm action, so ADR 0031 still adds no step.
const GOAL_REVEAL_MS = 5000
const goalRevealed = ref(false)
let revealTimer: ReturnType<typeof setTimeout> | undefined
const targetsText = computed(() => {
  const targets = goalPlan.value?.targets
  return targets ? `${targets.minutes} 分钟 · ${targets.questions} 题 · ${targets.words} 词` : ''
})
const revealRows = computed(() => {
  const targets = goalPlan.value?.targets
  return targets
    ? [
        { key: 'minutes', value: targets.minutes, unit: '分钟', label: '练习时间' },
        { key: 'questions', value: targets.questions, unit: '题', label: '答题数' },
        { key: 'words', value: targets.words, unit: '词', label: '完成词数' },
      ]
    : []
})
function endGoalReveal() {
  clearTimeout(revealTimer)
  revealTimer = undefined
  if (step.value === 0)
    step.value = 1
}

function updateAnswers(value: Partial<GoalAnswers>) {
  answers.value = value
  if (draftOwner)
    createGoalAnswerDraft(uni, draftOwner).write(value)
}
async function submitAnswers(value: GoalAnswers) {
  if (busy.value)
    return
  const owner = account.currentAccount.value?.id
  busy.value = true
  goalError.value = ''
  try {
    await learning.submitGoalAnswers(value)
    if (owner !== account.currentAccount.value?.id || !active.value)
      return
    goalSet.value = true
    createGoalAnswerDraft(uni, draftOwner).write({})
    if (goalPlan.value?.targets) {
      goalRevealed.value = true
      revealTimer = setTimeout(endGoalReveal, GOAL_REVEAL_MS)
    }
    else {
      step.value = 1
    }
  }
  catch {
    if (owner === account.currentAccount.value?.id)
      goalError.value = '目标没有保存，回答已保留，请重试。'
  }
  finally {
    busy.value = false
  }
}
const nextAfterOnboarding = computed(() => decideAfterOnboarding(wordbook.value))

onMounted(() => {
  stop = buddies.subscribe(value => snapshot.value = value)
})
onUnmounted(() => {
  stop?.()
  clearTimeout(revealTimer)
})
onShow(() => {
  active.value = true
  void loadBuddies()
  void loadGoal()
  void loadWordbook()
})
// A required questionnaire remains pending until the repository confirms completion.
onUnload(() => {
  active.value = false
  const accountId = account.currentAccount.value?.id
  if (accountId) {
    if (goalPlan.value?.onboarding === 'required' || goalLoading.value)
      leaveGoalOnboardingIncomplete(accountId)
    else markOnboardingSeen(accountId)
  }
})

async function loadBuddies() {
  if (buddiesLoading.value)
    return
  buddiesLoading.value = true
  buddiesError.value = ''
  try {
    await bootstrapApplication()
    await buddies.load()
    const id = meetBuddy.value?.id
    const bundle = id ? await buddies.loadBundle(id).catch(() => null) : null
    // Keep art already on screen for the same buddy when a later refresh fails.
    if (bundle || meetBundle.value?.buddyId !== id) {
      meetBundle.value = bundle
      meetFailed.value = false
    }
  }
  catch {
    // Meeting the buddy never blocks onboarding; continuing stays available.
    if (!meetBuddy.value)
      buddiesError.value = '伙伴暂时无法加载，可以先继续，稍后在伙伴页查看。'
  }
  finally {
    buddiesLoading.value = false
  }
}

function retryGoal() {
  goalError.value = ''
  void loadGoal()
}

function restoreDraft(owner: string | undefined) {
  if (owner && draftOwner !== owner) {
    draftOwner = owner
    answers.value = createGoalAnswerDraft(uni, owner).read()
  }
}

async function loadGoal() {
  // The first-run entry already read the plan to open this page; show it at once and only refresh.
  goalLoading.value = !learning.getSnapshot().goalPlanReady
  restoreDraft(account.currentAccount.value?.id)
  try {
    await bootstrapApplication()
    const owner = account.currentAccount.value?.id
    if (!owner)
      return
    restoreDraft(owner)
    await learning.loadGoalPlan()
    // Growth only feeds the legacy question-count card, used when the source has no goal plan.
    if (!goalPlan.value)
      await learning.loadGrowth()
    if (!active.value || owner !== account.currentAccount.value?.id)
      return
    if (goalPlan.value?.onboarding === 'completed' && step.value === 0) {
      goalSet.value = true
      step.value = 1
    }
    const goal = learning.getSnapshot().growth?.daily.goalQuestionCount ?? null
    savedGoal.value = goal
    initialGoal.value = goal
    if (goal !== null && goalDraft.value === null)
      goalDraft.value = goal
  }
  catch {
    // A failed refresh keeps a plan already on screen; only an unknown plan or legacy card reports it.
    if (!learning.getSnapshot().goalPlanReady || !goalPlan.value)
      goalError.value = '设置暂时无法加载，请重试。'
  }
  finally { goalLoading.value = false }
}

/** Whether the account already learns decides where onboarding hands over. */
async function loadWordbook() {
  try {
    await bootstrapApplication()
    const current = learning.getSnapshot()
    wordbook.value = wordbookPresence(current.wordbooksReady ? current : await learning.loadLearning())
  }
  catch {
    wordbook.value = 'unknown'
  }
}

function goTo(next: Step) {
  if (!busy.value)
    step.value = next
}

function chooseGoal(goal: number) {
  if (busy.value)
    return
  goalDraft.value = goal
  goalError.value = ''
}

async function confirmGoal() {
  const goal = goalDraft.value
  if (goal === null || busy.value)
    return
  busy.value = true
  goalError.value = ''
  try {
    if (goal !== savedGoal.value) {
      await learning.setDailyGoal(goal)
      savedGoal.value = goal
    }
    goalSet.value = true
    step.value = 1
  }
  catch {
    goalError.value = '每日目标没有保存，请重试或暂不设置。'
  }
  finally {
    busy.value = false
  }
}

/** Skipping sets no goal: a goal confirmed earlier in this flow is taken back, an existing one kept. */
async function skipGoal() {
  if (busy.value)
    return
  busy.value = true
  goalError.value = ''
  try {
    if (savedGoal.value !== initialGoal.value) {
      await learning.setDailyGoal(initialGoal.value)
      savedGoal.value = initialGoal.value
    }
    goalDraft.value = initialGoal.value
    goalSet.value = initialGoal.value !== null
    step.value = 1
  }
  catch {
    goalError.value = '每日目标没有恢复，请重试。'
  }
  finally {
    busy.value = false
  }
}

/**
 * Claims the default buddy with an empty claim. A failure never blocks onboarding: the Server grants
 * the buddy the first time one is needed.
 */
async function continueWithBuddy() {
  if (busy.value)
    return
  busy.value = true
  if (!buddies.getSnapshot().state?.currentBuddyId)
    await buddies.claimFree().catch(() => null)
  busy.value = false
  step.value = 2
  // The Server's grant decides the buddy; art for another one is loaded again.
  if (meetBuddy.value && meetBundle.value?.buddyId !== meetBuddy.value.id)
    void loadBuddies()
}

function openStudy() {
  const options = { url: '/pages/index' }
  // #ifdef MP-WEIXIN
  uni.switchTab({ ...options, fail: () => uni.reLaunch(options) })
  // #endif
  // #ifndef MP-WEIXIN
  uni.reLaunch(options)
  // #endif
}

function finish() {
  const accountId = account.currentAccount.value?.id
  if (busy.value)
    return
  if (accountId)
    markOnboardingSeen(accountId)
  if (nextAfterOnboarding.value === 'wordbooks') {
    // Replaces onboarding, so the first wordbook page has nothing to go back to.
    uni.redirectTo({ url: FIRST_WORDBOOK_URL, fail: openStudy })
    return
  }
  uni.navigateBack({ fail: openStudy })
}

function cardPosition(index: Step): 'done' | 'current' | 'next' | 'last' {
  const offset = index - step.value
  if (offset < 0)
    return 'done'
  return offset === 0 ? 'current' : offset === 1 ? 'next' : 'last'
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell header :header-scrolled="headerScrolled" :badge-celebrations-blocked="true">
    <!-- An unknown plan waits inside the questionnaire geometry (page-loading prototype, 2026-11-16). -->
    <view v-if="goalLoading || !learningSnapshot.goalPlanReady || (goalPlan && step === 0 && !goalRevealed)" class="w-full px-ctxa-5 pb-ctxa-6 pt-ctxa-4">
      <CtxaGoalQuestionnaire
        :answers="answers"
        :saving="busy"
        :error="goalError"
        :status="goalLoading ? 'loading' : learningSnapshot.goalPlanReady ? undefined : 'failed'"
        @change="updateAnswers"
        @submit="submitAnswers"
        @retry="retryGoal"
      />
    </view>
    <view v-else class="w-full flex flex-col px-ctxa-4 pb-ctxa-6 pt-ctxa-2">
      <!-- Only the legacy two-step flow counts its steps; after the two questions the pills show progress. -->
      <text v-if="!goalPlan" class="text-[13px] text-ctxa-ink-tertiary leading-[1.45]">
        开始之前，两件小事
      </text>

      <view class="mt-[14px] min-h-[36px] flex flex-wrap gap-ctxa-2">
        <view
          v-if="step > 0"
          class="onboarding-pill h-[32px] flex items-center gap-[6px] border border-ctxa-line rounded-ctxa-round border-solid bg-ctxa-surface px-ctxa-3 text-[13px]"
          :class="goalSet ? 'text-ctxa-ink font-700' : 'text-ctxa-ink-secondary'"
          :role="goalPlan ? undefined : 'button'"
          :tabindex="goalPlan ? undefined : 0"
          :aria-label="goalPlan ? (targetsText ? `每日目标 ${targetsText}` : '每日目标已设置') : goalSet ? `每天 ${goalDraft} 题，修改每日目标` : '每日目标稍后设置，返回修改'"
          @tap="!goalPlan && goTo(0)"
        >
          <view v-if="goalSet" class="i-hugeicons-tick-02 h-[14px] w-[14px] text-ctxa-accent-strong" aria-hidden="true" />
          <text aria-hidden="true">
            {{ targetsText || (goalSet ? `每天 ${goalDraft} 题` : '每日目标 · 稍后设置') }}
          </text>
        </view>
        <view
          v-if="step > 1 && meetBuddy"
          class="onboarding-pill h-[32px] flex items-center gap-[6px] border border-ctxa-line rounded-ctxa-round border-solid bg-ctxa-surface px-ctxa-3 text-[13px] text-ctxa-ink font-700"
          :aria-label="`伙伴 ${meetBuddy.name}`"
        >
          <view class="i-hugeicons-tick-02 h-[14px] w-[14px] text-ctxa-accent-strong" aria-hidden="true" />
          <text aria-hidden="true">
            {{ meetBuddy.name }}
          </text>
        </view>
      </view>

      <view class="onboarding-stack relative mt-[18px]">
        <!-- 1. Daily goal -->
        <view
          v-if="!goalPlan"
          class="onboarding-card"
          :class="`onboarding-card--${cardPosition(0)}`"
          role="group"
          aria-label="每日目标"
          :aria-hidden="cardPosition(0) === 'current' ? undefined : 'true'"
        >
          <text class="onboarding-rise text-[13px] text-ctxa-accent-strong font-700" style="--rise: 0">
            1 / 2 · 每日目标
          </text>
          <text class="onboarding-rise mt-ctxa-2 text-[24px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="1" style="--rise: 1">
            每天练几道题？
          </text>
          <text class="onboarding-rise mt-ctxa-2 text-[14px] text-ctxa-ink-secondary leading-[1.6]" style="--rise: 2">
            不管学哪本词本，新学和复习都算。随时能改，不设也能照常练习。
          </text>
          <view class="onboarding-rise mb-ctxa-4 mt-[18px] self-center" style="--rise: 3">
            <!-- Preview only: the ring shows the chosen size, never a reached tick. -->
            <CtxaGoalRing :ratio="goalDraft === null ? 0 : 1" :size="128" :stroke="9">
              <text class="text-[36px] text-ctxa-ink font-700 leading-[1.05] tabular-nums">
                {{ goalDraft ?? '–' }}
              </text>
              <text class="mt-ctxa-1 text-[13px] text-ctxa-ink-secondary">
                题 / 天
              </text>
            </CtxaGoalRing>
          </view>
          <view class="onboarding-rise grid grid-cols-4 gap-ctxa-2" role="group" aria-label="每天题数" style="--rise: 4">
            <view
              v-for="value in DAILY_GOAL_PRESETS"
              :key="value"
              class="onboarding-choice box-border min-h-[52px] flex items-baseline justify-center gap-[2px] border-2 rounded-ctxa-sm border-solid pt-[14px] text-[19px] font-700 tabular-nums"
              :class="goalDraft === value
                ? 'border-ctxa-accent bg-ctxa-surface-muted text-ctxa-accent-strong'
                : 'border-transparent bg-ctxa-surface-muted text-ctxa-ink'"
              role="button"
              tabindex="0"
              :aria-pressed="goalDraft === value ? 'true' : 'false'"
              :aria-label="`每天 ${value} 题`"
              @tap="chooseGoal(value)"
            >
              <text>{{ value }}</text>
              <text class="text-[12px] text-ctxa-ink-secondary font-400">
                题
              </text>
            </view>
          </view>
          <text v-if="goalError" class="mt-ctxa-3 text-[13px] text-ctxa-negative leading-[1.45]" role="alert">
            {{ goalError }}
          </text>
          <view class="onboarding-rise mt-auto flex flex-col gap-ctxa-1 pt-ctxa-4" style="--rise: 5">
            <CtxaButton :disabled="goalDraft === null || busy" :loading="busy && step === 0" @click="confirmGoal">
              就这样
            </CtxaButton>
            <view class="onboarding-skip min-h-[44px] flex items-center justify-center text-[14px] text-ctxa-ink-secondary font-700" role="button" tabindex="0" @tap="skipGoal">
              暂不设置
            </view>
          </view>
        </view>
        <view
          v-else-if="goalRevealed && goalPlan?.targets"
          class="onboarding-card"
          :class="`onboarding-card--${cardPosition(0)}`"
          role="group"
          aria-label="每日目标已设置"
          :aria-hidden="cardPosition(0) === 'current' ? undefined : 'true'"
          @tap="endGoalReveal"
        >
          <!-- The result sits in the middle of the card, so the spare height is shared above and below it. -->
          <view class="flex flex-1 flex-col justify-center" role="status">
            <view class="onboarding-rise flex items-center gap-[6px] text-[13px] text-ctxa-accent-strong font-700" style="--rise: 0">
              <view class="i-hugeicons-tick-02 h-[14px] w-[14px]" aria-hidden="true" />
              <text>每日目标已设置</text>
            </view>
            <text class="onboarding-rise mt-ctxa-2 text-[24px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="1" style="--rise: 1">
              每天练到这些就算达成
            </text>
            <view class="grid grid-cols-3 mt-[22px] gap-ctxa-2">
              <view
                v-for="(item, index) in revealRows"
                :key="item.key"
                class="onboarding-rise flex flex-col items-center gap-[6px] rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-1 pb-[14px] pt-ctxa-4"
                :style="`--rise: ${index + 2}`"
                :aria-label="`${item.label} ${item.value} ${item.unit}`"
              >
                <text class="text-[28px] text-ctxa-ink font-700 leading-[1.1] tabular-nums" aria-hidden="true">
                  {{ item.value }}<text class="ml-[2px] text-[14px]">
                    {{ item.unit }}
                  </text>
                </text>
                <text class="text-[13px] text-ctxa-ink-secondary" aria-hidden="true">
                  {{ item.label }}
                </text>
              </view>
            </view>
            <text class="onboarding-rise mt-ctxa-4 text-[14px] text-ctxa-ink-secondary leading-[1.6]" style="--rise: 5">
              三项都是下限，时间可以分几次累计。之后可以在「目标」页调整或关闭。
            </text>
          </view>
          <view class="onboarding-rise flex flex-col gap-ctxa-1 pt-ctxa-4" style="--rise: 6">
            <view class="onboarding-hold h-[3px] overflow-hidden rounded-ctxa-round bg-ctxa-line" aria-hidden="true">
              <view class="onboarding-hold__bar h-full w-full bg-ctxa-accent" :style="`animation-duration: ${GOAL_REVEAL_MS}ms`" />
            </view>
            <view class="onboarding-skip min-h-[44px] flex items-center justify-center text-[14px] text-ctxa-ink-secondary" role="button" tabindex="0">
              轻点继续
            </view>
          </view>
        </view>

        <!-- 2. Meet the buddy (ADR 0040): no picker, one continue button. -->
        <view
          class="onboarding-card"
          :class="`onboarding-card--${cardPosition(1)}`"
          role="group"
          :aria-label="meetBuddy ? `认识 ${meetBuddy.name}` : '认识伙伴'"
          :aria-hidden="cardPosition(1) === 'current' ? undefined : 'true'"
        >
          <text v-if="!goalPlan" class="onboarding-rise text-[13px] text-ctxa-accent-strong font-700" style="--rise: 0">
            2 / 2 · 伙伴
          </text>
          <text class="onboarding-rise mt-ctxa-2 text-[24px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="1" style="--rise: 1">
            {{ meetBuddy ? `认识 ${meetBuddy.name}` : '认识伙伴' }}
          </text>
          <text class="onboarding-rise mt-ctxa-2 text-[14px] text-ctxa-ink-secondary leading-[1.6]" style="--rise: 2">
            它会陪你一起练习，见证每次进步。
          </text>
          <view class="onboarding-rise mt-[18px] flex flex-1 flex-col items-center justify-center gap-ctxa-2" style="--rise: 3" :aria-busy="meetState === 'waiting' ? 'true' : undefined">
            <view v-if="step === 1 && meetState === 'ready'" class="onboarding-arrive">
              <CtxaBuddyPeek
                :bundle="meetBundle"
                :size="184"
                framed
                :active="active"
                :label="meetBuddy?.name"
                @failed="meetFailed = true"
              />
            </view>
            <view v-else class="h-[184px] w-[184px] flex items-center justify-center rounded-ctxa-md bg-ctxa-surface-muted" aria-hidden="true">
              <view v-if="meetState === 'failed'" class="i-hugeicons-image-02 h-[32px] w-[32px] text-ctxa-ink-tertiary" />
            </view>
            <text v-if="meetBuddy" class="onboarding-arrive text-[18px] text-ctxa-ink font-700">
              {{ meetBuddy.name }}
            </text>
            <view v-else-if="meetState === 'waiting'" class="my-[3px] h-[19px] w-[72px] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
          </view>
          <text v-if="buddiesError" class="mt-ctxa-3 text-[13px] text-ctxa-ink-secondary leading-[1.45]" role="alert">
            {{ buddiesError }}
          </text>
          <view class="onboarding-rise mt-auto flex flex-col gap-ctxa-1 pt-ctxa-4" style="--rise: 4">
            <CtxaButton :disabled="busy" :loading="busy && step === 1" @click="continueWithBuddy">
              继续
            </CtxaButton>
          </view>
        </view>

        <!-- 3. Ready -->
        <view
          class="onboarding-card items-center text-center"
          :class="`onboarding-card--${cardPosition(2)}`"
          role="group"
          aria-label="准备开始"
          :aria-hidden="cardPosition(2) === 'current' ? undefined : 'true'"
        >
          <view v-if="step === 2" class="onboarding-speech relative mt-ctxa-2 rounded-ctxa-sm bg-ctxa-surface-muted px-[14px] py-[10px] text-[16px] text-ctxa-ink font-700" role="status">
            准备好了吗？我陪你。
          </view>
          <view class="onboarding-rise mt-[14px]" style="--rise: 1">
            <CtxaBuddyPeek
              v-if="step === 2 && meetState === 'ready'"
              :bundle="meetBundle"
              :size="184"
              framed
              :active="active"
              :label="meetBuddy?.name"
              @failed="meetFailed = true"
            />
            <view v-else class="h-[184px] w-[184px] flex items-center justify-center rounded-ctxa-md bg-ctxa-surface-muted">
              <view class="i-hugeicons-image-02 h-[32px] w-[32px] text-ctxa-ink-tertiary" aria-hidden="true" />
            </view>
          </view>
          <view class="onboarding-rise mt-[18px] w-full flex flex-col gap-ctxa-2" style="--rise: 2">
            <view class="min-h-[44px] flex items-center justify-between rounded-ctxa-sm bg-ctxa-surface-muted px-[14px] text-[14px] text-ctxa-ink-secondary">
              <text>每日目标</text>
              <text class="text-[15px] text-ctxa-ink font-700">
                {{ targetsText || (goalSet ? `每天 ${goalDraft} 题` : '未设置') }}
              </text>
            </view>
            <view class="min-h-[44px] flex items-center justify-between rounded-ctxa-sm bg-ctxa-surface-muted px-[14px] text-[14px] text-ctxa-ink-secondary">
              <text>伙伴</text>
              <text class="text-[15px] text-ctxa-ink font-700">
                {{ meetBuddy?.name ?? '稍后在伙伴页查看' }}
              </text>
            </view>
          </view>
          <view class="onboarding-rise mt-auto w-full flex flex-col gap-ctxa-1 pt-ctxa-4" style="--rise: 3">
            <CtxaButton :disabled="busy" @click="finish">
              {{ nextAfterOnboarding === 'wordbooks' ? '去选词本' : '开始学习' }}
            </CtxaButton>
            <text v-if="nextAfterOnboarding === 'wordbooks'" class="min-h-[44px] flex items-center justify-center text-[14px] text-ctxa-ink-secondary">
              选好词本就能开始第一组练习
            </text>
          </view>
        </view>
      </view>
    </view>
  </CtxaAppShell>
</template>

<style scoped>
/* The stack fills the screen below the pills; every card shares its box and moves only by transform. */
.onboarding-stack {
  min-height: 470px;
  height: calc(100vh - var(--ctxa-app-header-space) - 130px - env(safe-area-inset-bottom));
}

.onboarding-card {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  box-sizing: border-box;
  flex-direction: column;
  height: calc(100% - 20px);
  overflow-y: auto;
  padding: 22px 20px 20px;
  border-radius: var(--ctxa-radius-xl);
  background: var(--ctxa-surface);
  box-shadow: var(--ctxa-shadow-card-soft);
  transform-origin: 50% 0;
  transition: transform 620ms cubic-bezier(0.16, 1, 0.3, 1), opacity 420ms ease;
}

.onboarding-card--current {
  z-index: 3;
}

/* Cards still to come peek out below the current one as edges only. */
.onboarding-card--next {
  z-index: 2;
  opacity: 0.55;
  pointer-events: none;
  transform: translateY(16px) scale(0.94);
}

.onboarding-card--last {
  z-index: 1;
  opacity: 0.25;
  pointer-events: none;
  transform: translateY(30px) scale(0.88);
}

.onboarding-card--next .onboarding-rise,
.onboarding-card--last .onboarding-rise,
.onboarding-card--next .onboarding-choice,
.onboarding-card--last .onboarding-choice {
  visibility: hidden;
}

/* An answered card folds up towards its pill. */
.onboarding-card--done {
  z-index: 4;
  opacity: 0;
  pointer-events: none;
  transform: translateY(-70px) scale(0.5);
}

/* The raised card's content arrives in reading order. */
.onboarding-card--current .onboarding-rise {
  animation: onboarding-rise 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: calc(var(--rise, 0) * 60ms);
}

.onboarding-pill {
  position: relative;
  animation: onboarding-pill-in 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

/* The pill stays 32px tall; its tap area reaches the 44px minimum. */
.onboarding-pill::after {
  position: absolute;
  top: -6px;
  right: 0;
  bottom: -6px;
  left: 0;
  content: '';
}

/* The line arrives once the buddy has climbed out. */
.onboarding-speech {
  animation: onboarding-speech 3000ms var(--ctxa-ease) both;
}

.onboarding-speech::after {
  position: absolute;
  bottom: -5px;
  left: 50%;
  width: 10px;
  height: 10px;
  margin-left: -5px;
  background: var(--ctxa-surface-muted);
  content: '';
  transform: rotate(45deg);
}

.onboarding-choice,
.onboarding-skip,
.onboarding-pill {
  cursor: pointer;
}

.onboarding-choice {
  transition: transform 160ms var(--ctxa-ease), border-color 160ms var(--ctxa-ease);
}

.onboarding-choice:active {
  transform: scale(0.97);
}

.onboarding-choice:focus-visible,
.onboarding-skip:focus-visible,
.onboarding-pill:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

/* Fills while the saved targets are on show; the duration comes from the page timer. */
.onboarding-card--current .onboarding-hold__bar {
  transform-origin: 0 50%;
  animation: onboarding-hold 5000ms linear both;
}

@keyframes onboarding-hold {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

@keyframes onboarding-rise {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}

@keyframes onboarding-pill-in {
  from { opacity: 0; transform: translateY(18px) scale(0.8); }
  to { opacity: 1; transform: none; }
}

/* Buddies and names that land in a waiting tile fade in where the placeholder stood. */
.onboarding-arrive {
  animation: onboarding-arrive 200ms ease-out both;
}

@keyframes onboarding-arrive {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes onboarding-speech {
  0%, 80% { opacity: 0; transform: translateY(6px) scale(0.9); }
  92%, 100% { opacity: 1; transform: none; }
}

/* Reduced motion: cards switch in place and every line is simply there. */
@media (prefers-reduced-motion: reduce) {
  .onboarding-card,
  .onboarding-choice {
    transition: none;
  }

  .onboarding-card--current .onboarding-rise,
  .onboarding-pill,
  .onboarding-speech,
  .onboarding-arrive {
    animation: none;
  }

  .onboarding-choice:active {
    transform: none;
  }

  /* A bar that cannot fill would read as already done; the tap hint remains. */
  .onboarding-hold {
    display: none;
  }
}
</style>
