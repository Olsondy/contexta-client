<script setup lang="ts">
import { useAccountResource } from '@/composables/useAccountResource'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useDailyGoalEditor } from '@/composables/useDailyGoalEditor'
import { useGoalPlanEditor } from '@/composables/useGoalPlanEditor'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageBlurTransition } from '@/composables/usePageBlurTransition'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { TODAY_GROWTH_DELAY_MS, useTodayProgressGrowth } from '@/composables/useTodayProgressGrowth'
import { formatLocalDate, useLearningData } from '@/data/learning'
import { goalPlanRows } from '@/domain/goal-plan'
import { describeTodayCards, describeTodayGoal, describeTodayPlanGoal, describeTodayWordbooks, formatTodayDate, TODAY_ARC_SEGMENTS } from '@/domain/today'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

// 今日 (ADR 0028): today's practice against the daily goal, and the one place the goal is set.
// Practice facts come from the Server; only the equal-weight display percentage is derived here.

definePage({ layout: false })

const account = useAccountStore()
const pageCanvasStyle = usePageCanvas()
const loginRequired = computed(() => !account.isAuthenticated.value)
const openLogin = useLoginEntry()
const learning = useLearningData()
const learningSnapshot = useLearningSnapshot(learning)
const goalEditor = useDailyGoalEditor(learning)
const planEditor = useGoalPlanEditor(learning)
const dayRevision = ref(0)
let shownDay = formatLocalDate(new Date())
const resourceOwner = () => !loginRequired.value && account.currentAccount.value?.id ? `${account.currentAccount.value.id}:${dayRevision.value}` : null
const planResource = useAccountResource(resourceOwner, async () => {
  await bootstrapApplication()
  return (await learning.loadGoalPlan()).goalPlan
}, learningSnapshot.value.goalPlanReady && (!learningSnapshot.value.goalPlan || learningSnapshot.value.goalPlan.date === shownDay) ? { value: learningSnapshot.value.goalPlan } : undefined)
const growthResource = useAccountResource(resourceOwner, async () => {
  await bootstrapApplication()
  return (await learning.loadGrowth()).growth
}, learningSnapshot.value.growthReady && learningSnapshot.value.growth?.daily.date === shownDay ? { value: learningSnapshot.value.growth } : undefined)
const summaryResource = useAccountResource(resourceOwner, async () => {
  await bootstrapApplication()
  return learning.getTodaySummary()
})
const progressResource = useAccountResource(resourceOwner, async () => {
  await bootstrapApplication()
  return learning.loadProgress()
})
const resumeResource = useAccountResource(resourceOwner, async () => {
  await bootstrapApplication()
  const wordbookId = (await learning.loadProgress()).activeWordbookId
  return wordbookId ? learning.getResumeTarget(wordbookId) : null
})
// Snapshot updates from target editors and accepted training events remain authoritative.
const goalPlan = computed(() => planResource.ready.value && !loginRequired.value ? learningSnapshot.value.goalPlan : null)
const growth = computed(() => growthResource.ready.value && !loginRequired.value
  && (!goalPlan.value?.date || learningSnapshot.value.growth?.daily.date === goalPlan.value.date)
  ? learningSnapshot.value.growth
  : null)
const todaySummary = computed(() => summaryResource.value.value
  && (!goalPlan.value?.date || summaryResource.value.value.date === goalPlan.value.date)
  ? summaryResource.value.value
  : null)
const legacyGoalReady = computed(() => planResource.ready.value && !goalPlan.value?.targets && goalPlan.value?.onboarding !== 'required' && goalPlan.value?.mode !== 'threePart')
const goalWaiting = computed(() => planResource.waiting.value || (legacyGoalReady.value && growthResource.waiting.value))
const summaryWaiting = computed(() => !loginRequired.value && (summaryResource.waiting.value || (summaryResource.loading.value && !todaySummary.value)))
const planGoal = computed(() => goalPlan.value?.targets ? describeTodayPlanGoal(goalPlan.value) : null)
const goalDetails = computed(() => goalPlan.value?.targets && goalPlan.value.enabled
  ? goalPlanRows(goalPlan.value).filter(row => row.key !== planGoal.value?.focusKey).map(row => ({
      ...row,
      caption: row.key === 'questions' ? '答题进度' : row.key === 'minutes' ? '练习时间' : '完成词数',
      suffix: row.key === 'minutes' ? ' 分钟' : '',
    }))
  : [])
const goal = computed(() => planGoal.value ?? (legacyGoalReady.value && growth.value ? describeTodayGoal(growth.value.daily) : null))
const goalFailed = computed(() => !goal.value && !goalWaiting.value)
const dateLabel = computed(() => formatTodayDate(goalPlan.value?.date || growth.value?.daily.date || ''))
const { motionClasses, leave, motionAllowed } = usePageBlurTransition('today', () => (
  account.sessionConfirmation.value !== 'checking' && account.sessionConfirmation.value !== 'unavailable'
))
const { lit, grownFrom, displayed } = useTodayProgressGrowth(() => goal.value
  ? {
      key: `${account.currentAccount.value?.id ?? ''}:${goalPlan.value?.date || growth.value?.daily.date || ''}`,
      segments: goal.value.litSegments,
      metric: goal.value.caption,
      value: /^\d+$/.test(goal.value.valueText) ? goal.value.handled : null,
    }
  : null, { motionAllowed })
// Segments fan from -110deg to 110deg; the tone only varies the lit colour, never carries meaning.
const ARC_TONES = [1, 0.72, 0.86, 0.64, 0.92]
const segments = computed(() => Array.from({ length: TODAY_ARC_SEGMENTS }, (_, index) => ({
  index,
  lit: index < lit.value,
  growing: index >= grownFrom.value && index < lit.value,
  style: {
    'transform': `rotate(${-110 + index * 22}deg) translateY(-122px)`,
    '--today-arc-delay': `${TODAY_GROWTH_DELAY_MS + Math.max(0, index - grownFrom.value) * 55}ms`,
    '--today-arc-tone': String(goal.value?.state === 'reached' ? 1 : ARC_TONES[index % ARC_TONES.length]),
  },
})))
// Points, XP and the per-wordbook split exist only in the Server's summary; without it the page keeps
// the arc and the question total.
const cards = computed(() => growth.value || todaySummary.value ? describeTodayCards(growth.value?.daily ?? todaySummary.value!, todaySummary.value) : [])
const rewardSlots = computed(() => ([{ key: 'points', label: '积分' }, { key: 'xp', label: 'XP' }]).map(slot => ({ ...slot, value: cards.value.find(card => card.key === slot.key) })))
const questionCard = computed(() => cards.value.find(card => card.key === 'questions'))
const wordbookRows = computed(() => (
  todaySummary.value ? describeTodayWordbooks(todaySummary.value, learningSnapshot.value.wordbooks) : null
))
// The practice entry exists only on a day without practice; an unfinished group is continued directly.
const resumeTarget = computed(() => {
  const target = resumeResource.value.value
  return target?.wordbookId === learningSnapshot.value.activeWordbookId ? target : null
})
const practiceText = computed(() => resumeTarget.value ? `继续练 ${resumeTarget.value.word}` : '去练习')
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

function openGoalQuestionnaire() {
  leave(onFailure => uni.navigateTo({ url: '/pages/onboarding/index', fail: onFailure }))
}

function startPractice() {
  const target = resumeTarget.value
  leave((onFailure) => {
    const fail = () => {
      onFailure()
      showToast('暂时无法进入练习，请重试', 'error')
    }
    if (target)
      uni.navigateTo({ url: `/pages/session/index?word=${encodeURIComponent(target.word)}&wordbook=${encodeURIComponent(target.wordbookId)}`, fail })
    else
      uni.switchTab({ url: '/pages/index', fail })
  })
}

watch(() => account.currentAccount.value?.id, () => {
  goalEditor.reset()
  planEditor.reset()
}, { flush: 'sync' })

function retryGoal() {
  void planResource.load()
  void growthResource.load()
}

function editGoal() {
  if (!goal.value)
    return
  if (goalPlan.value?.targets)
    planEditor.show()
  else if (legacyGoalReady.value)
    goalEditor.openEditor()
}

async function syncToday() {
  // Device day changes invalidate presentation only; all practice dates still come from responses.
  const day = formatLocalDate(new Date())
  if (day !== shownDay) {
    shownDay = day
    dayRevision.value++
  }
  void progressResource.load()
  await Promise.all([
    planResource.load(),
    growthResource.load(),
    summaryResource.load().then(() => todaySummary.value?.wordbooks.length === 0 ? resumeResource.load() : undefined),
  ])
}

watch(resourceOwner, () => {
  if (!loginRequired.value)
    void syncToday()
}, { flush: 'post' })

onLoad(() => void syncToday())
onShow(() => void syncToday())
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell active-nav="today" :header-scrolled="headerScrolled">
    <view
      class="w-full flex flex-1 flex-col gap-ctxa-4 px-ctxa-4 pt-ctxa-3 ctxa-page-motion"
      :class="motionClasses"
    >
      <view class="ctxa-motion-layer ctxa-stagger-0">
        <CtxaStatusTitle title="今日目标">
          <template #aside>
            <text v-if="dateLabel" class="text-[13px] text-ctxa-ink-tertiary tabular-nums">
              {{ dateLabel }}
            </text>
          </template>
        </CtxaStatusTitle>
      </view>
      <view class="ctxa-motion-layer ctxa-stagger-1">
        <view v-if="!loginRequired && goalPlan && !goalPlan.targets && goalPlan.onboarding === 'required'" class="flex flex-col gap-ctxa-4">
          <text class="text-[16px] text-ctxa-ink-secondary">
            回答两个问题，找到适合你的练习节奏。
          </text>
          <CtxaButton @click="openGoalQuestionnaire">
            设置每日目标
          </CtxaButton>
        </view>
        <view v-else class="today-arc relative h-[216px]" :aria-label="loginRequired ? '登录后查看每日目标' : goal?.label ?? (goalWaiting ? '每日目标加载中' : '每日目标暂不可用')">
          <template v-if="loginRequired || !goalFailed">
            <view aria-hidden="true">
              <view v-for="segment in segments" :key="segment.index" class="today-arc__segment absolute" :class="{ 'today-arc__segment--lit': segment.lit, 'today-arc__segment--growing': segment.growing }" :style="segment.style" />
            </view>
            <view class="absolute left-0 right-0 top-[96px] flex flex-col items-center gap-ctxa-1">
              <template v-if="goal">
                <text class="text-[13px] text-ctxa-ink-tertiary">
                  {{ goal.caption }}
                </text>
                <view class="ctxa-content-reveal flex items-baseline gap-[6px] tabular-nums">
                  <text class="text-ctxa-ink font-700 leading-none tracking-[-0.03em]" :class="goalPlan?.targets && goal.goal === null ? 'text-[32px]' : 'text-[48px]'">
                    {{ displayed ?? goal.valueText }}
                  </text>
                  <text v-if="goal.goal !== null" class="text-[18px] text-ctxa-ink-secondary">
                    / {{ goal.goal }} {{ goal.unit }}
                  </text>
                </view>
                <text class="text-[14px] text-ctxa-ink-secondary">
                  {{ goal.hint }}
                </text>
              </template>
              <template v-else-if="loginRequired">
                <text class="text-[13px] text-ctxa-ink-tertiary">
                  每日目标
                </text>
                <text class="text-[48px] text-ctxa-ink-tertiary font-700 leading-none">
                  —
                </text>
                <text class="text-[14px] text-ctxa-ink-secondary">
                  登录后查看今天的练习。
                </text>
              </template>
              <template v-else>
                <view class="today-skeleton h-[13px] w-[64px] rounded-ctxa-xs" />
                <view class="today-skeleton h-[46px] w-[130px] rounded-ctxa-xs" />
                <view class="today-skeleton h-[14px] w-[92px] rounded-ctxa-xs" />
              </template>
            </view>
          </template>
          <view v-else class="h-full flex flex-col items-center justify-center gap-ctxa-3" role="alert">
            <text class="text-[16px] text-ctxa-ink-secondary">
              每日目标暂时无法读取。
            </text>
            <CtxaButton variant="quiet" :block="false" @click="retryGoal">
              重新载入
            </CtxaButton>
          </view>
        </view>
      </view>
      <view class="min-h-[64px] flex flex-col items-center gap-ctxa-3 ctxa-motion-layer ctxa-stagger-2">
        <view v-if="loginRequired" class="max-w-[240px] w-full">
          <CtxaButton @click="openLogin">
            登录
          </CtxaButton>
        </view>
        <template v-else-if="goal">
          <view v-if="goalDetails.length" class="ctxa-content-reveal flex flex-wrap justify-center gap-ctxa-2 text-[12px] text-ctxa-ink-secondary">
            <text v-for="item in goalDetails" :key="item.key">
              {{ item.caption }} {{ item.value }}/{{ item.target }}{{ item.suffix }}
            </text>
          </view>
          <view class="ctxa-content-reveal today-entry min-h-[44px] flex items-center gap-[6px] rounded-ctxa-round bg-ctxa-surface px-ctxa-4 text-[14px] text-ctxa-ink font-700" role="button" tabindex="0" :aria-label="goal.entryLabel" @tap="editGoal">
            <view class="i-ph-target h-[16px] w-[16px] text-ctxa-accent-strong" aria-hidden="true" /><text>{{ goal.entryText }}</text>
          </view>
        </template>
        <template v-else-if="goalWaiting">
          <view class="today-skeleton h-[14px] w-[120px] rounded-ctxa-xs" /><view class="today-skeleton h-[32px] w-[150px] rounded-ctxa-round" />
        </template>
        <view v-if="!loginRequired && goalPlan?.onboarding === 'exempt'" class="today-entry min-h-[44px] flex items-center text-[16px] text-ctxa-accent-strong" role="button" tabindex="0" @tap="openGoalQuestionnaire">
          回答两题，设置三项目标
        </view>
      </view>

      <view class="flex flex-col gap-ctxa-3">
        <view class="flex flex-wrap items-baseline justify-between gap-ctxa-2 ctxa-motion-layer ctxa-stagger-3">
          <text class="block px-ctxa-1 pt-ctxa-1 text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            今日获得
          </text>
          <text v-if="questionCard" class="text-[13px] text-ctxa-ink-secondary tabular-nums">
            今天共答 {{ questionCard.value }} 题
          </text>
        </view>
        <view class="flex gap-[10px]">
          <view
            v-for="(card, index) in rewardSlots"
            :key="card.key"
            class="min-w-0 flex flex-1 flex-col gap-ctxa-3 rounded-ctxa-md px-ctxa-4 py-ctxa-4 ctxa-motion-layer"
            :class="card.key === 'points' ? 'bg-[var(--ctxa-surface-accent)]' : 'bg-ctxa-surface'"
            :style="{ '--stagger-index': 4 + index }"
            role="text"
            :aria-label="loginRequired ? `${card.label}，登录后查看` : card.value?.aria ?? (summaryWaiting ? `${card.label}加载中` : `${card.label}暂不可用`)"
          >
            <text class="text-[12px] text-ctxa-ink-tertiary" aria-hidden="true">
              {{ card.label }}
            </text>
            <view v-if="summaryWaiting" class="today-skeleton h-[40px] w-[60%] rounded-ctxa-xs" />
            <text v-else class="ctxa-content-reveal break-all text-[36px] text-ctxa-ink font-700 leading-[1.1] tabular-nums" aria-hidden="true">
              {{ card.value?.value ?? '—' }}
            </text>
          </view>
        </view>
      </view>

      <view class="flex flex-col gap-ctxa-3 ctxa-motion-layer ctxa-stagger-7">
        <view class="flex items-baseline justify-between px-ctxa-1 pt-ctxa-1">
          <text class="text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            今日已学词本
          </text>
          <text v-if="wordbookRows?.length" class="text-[13px] text-ctxa-ink-secondary">
            {{ wordbookRows.length }} 本
          </text>
        </view>
        <view v-if="loginRequired" class="rounded-ctxa-lg bg-ctxa-surface p-ctxa-4">
          <text class="block text-[14px] text-ctxa-ink-secondary leading-[1.55]">
            登录后查看今天练习过的词本。
          </text>
        </view>
        <view v-else-if="summaryWaiting" class="flex gap-[14px] rounded-ctxa-lg bg-ctxa-surface p-ctxa-4" aria-label="今日已学词本加载中">
          <view class="today-skeleton h-[76px] w-[60px] flex-none rounded-ctxa-sm" />
          <view class="flex flex-1 flex-col justify-between py-ctxa-1">
            <view class="today-skeleton h-[18px] w-[65%] rounded-ctxa-xs" /><view class="today-skeleton h-[12px] w-[40%] rounded-ctxa-xs" /><view class="today-skeleton h-[24px] w-[90%] rounded-ctxa-xs" />
          </view>
        </view>
        <view v-else-if="!todaySummary" class="min-h-[108px] flex items-center justify-between gap-ctxa-3 rounded-ctxa-lg bg-ctxa-surface p-ctxa-4" role="status">
          <text class="text-[14px] text-ctxa-ink-secondary">
            今天的练习记录暂不可用。
          </text><CtxaButton variant="quiet" :block="false" @click="summaryResource.load()">
            重新载入
          </CtxaButton>
        </view>
        <view v-else-if="wordbookRows?.length === 0" class="rounded-ctxa-lg bg-ctxa-surface p-ctxa-4">
          <text class="block text-[14px] text-ctxa-ink-secondary leading-[1.55]">
            今天还没有练习。做完第一题，这里就会出现。
          </text>
          <view class="mt-[14px]">
            <CtxaButton @click="startPractice">
              <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                {{ practiceText }}
              </text>
              <view class="i-hugeicons-arrow-right-01 h-[18px] w-[18px] flex-none" aria-hidden="true" />
            </CtxaButton>
          </view>
        </view>
        <view v-else class="ctxa-content-reveal rounded-ctxa-lg bg-ctxa-surface px-ctxa-4">
          <view
            v-for="(row, index) in wordbookRows"
            :key="row.wordbookId"
            class="flex gap-[14px] py-ctxa-4"
            :class="index ? 'border-0 border-t border-ctxa-line border-solid' : ''"
            role="group"
            :aria-label="row.label"
          >
            <view class="ctxa-book-thumb relative h-[76px] w-[60px] flex-none overflow-hidden bg-ctxa-surface-strong">
              <CtxaResourceImage :src="row.coverUrl" />
            </view>
            <view class="min-w-0 flex flex-1 flex-col justify-between gap-[10px]" aria-hidden="true">
              <view class="flex items-start justify-between gap-ctxa-3">
                <view class="min-w-0 flex flex-col gap-[2px]">
                  <text class="break-words text-[16px] text-ctxa-ink font-700 leading-[1.4]">
                    {{ row.name }}
                  </text>
                  <text v-if="row.lastActivity" class="text-[12px] text-ctxa-ink-tertiary tabular-nums">
                    {{ row.lastActivity }}
                  </text>
                </view>
                <view class="flex flex-none items-baseline gap-[3px] tabular-nums">
                  <text class="text-[22px] text-ctxa-ink font-700 leading-none">
                    {{ row.questions }}
                  </text>
                  <text class="text-[12px] text-ctxa-ink-secondary">
                    题
                  </text>
                </view>
              </view>
              <view class="flex flex-wrap gap-x-ctxa-4 gap-y-ctxa-2">
                <view v-for="fact in row.facts" :key="fact.label" class="flex flex-col gap-[2px]">
                  <text class="text-[11px] text-ctxa-ink-tertiary">
                    {{ fact.label }}
                  </text>
                  <text class="break-all text-[14px] text-ctxa-ink font-700 tabular-nums">
                    {{ fact.value }}
                  </text>
                </view>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>

    <CtxaGoalPlanSheet v-if="goalPlan?.targets" :open="planEditor.open.value" :plan="goalPlan" :saving="planEditor.saving.value" :error="planEditor.error.value" @close="planEditor.close" @save="planEditor.save" />
    <CtxaDailyGoalSheet
      :open="goalEditor.open.value"
      :handled="growth?.daily.handledQuestionCount ?? 0"
      :goal="growth?.daily.goalQuestionCount ?? null"
      :saving="goalEditor.saving.value"
      :error="goalEditor.error.value"
      @close="goalEditor.close"
      @save="goalEditor.save"
    />
  </CtxaAppShell>
</template>

<style scoped>
/* Each segment sits on the arc's centre and is turned outwards; the inline transform places it. */
.today-arc__segment {
  top: 146px;
  left: 50%;
  width: 28px;
  height: 44px;
  margin: -22px 0 0 -14px;
  border-radius: 12px;
  background: var(--ctxa-surface-strong);
}

.today-arc__segment--lit {
  background: var(--ctxa-accent);
  opacity: var(--today-arc-tone);
}

.today-arc__segment--growing {
  animation: today-arc-lit 320ms var(--ctxa-ease) var(--today-arc-delay) both;
}

.today-entry {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease);
}

.today-entry:active {
  opacity: 0.72;
}

.today-entry:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

.today-skeleton {
  background: var(--ctxa-surface-strong);
}

@keyframes today-arc-lit {
  from {
    background: var(--ctxa-surface-strong);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .today-arc__segment--growing {
    animation: none;
  }
}
</style>
