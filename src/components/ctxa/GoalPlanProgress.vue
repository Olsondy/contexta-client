<script setup lang="ts">
import type { TodaySummary } from '@/data/learning'
import type { GoalPlan } from '@/domain/goal-plan'
import { goalInfoRemainingAt, standardEase } from '@/domain/daily-goal'
import { goalPlanRows } from '@/domain/goal-plan'
import { describeTodayPlanGoal } from '@/domain/today'

const props = defineProps<{ plan: GoalPlan, open: boolean, summary: TodaySummary | null, summaryLoading: boolean, summaryError: boolean }>()
const emit = defineEmits<{ retry: [] }>()
const rows = computed(() => goalPlanRows(props.plan))
const overall = computed(() => describeTodayPlanGoal(props.plan))
const status = computed(() => overall.value.state === 'reached' ? '已完成' : `进行中 · ${rows.value.filter(row => row.reached).length}/3`)
const statistics = computed(() => [
  { label: '今日 XP', value: props.summary ? `+${props.summary.xpGranted}` : '—' },
  { label: '今日积分', value: props.summary ? `+${props.summary.pointsGranted}` : '—' },
  { label: '总题数', value: props.summary ? String(props.summary.handledQuestionCount) : '—' },
])
const ticks = Array.from({ length: 12 }, (_, index) => ({ index, long: index % 3 === 0, turn: index * 30 }))
const progress = ref(0)
const questions = computed(() => rows.value[0])
const remaining = computed(() => Math.max(0, questions.value.target - questions.value.value))
const animatedRemaining = computed(() => goalInfoRemainingAt({ goal: questions.value.target, remaining: remaining.value }, progress.value))
let timer: ReturnType<typeof setTimeout> | undefined
let motionAllowed = true
// #ifdef H5
motionAllowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif
watch(() => props.open, (open) => {
  clearTimeout(timer)
  if (!open)
    return
  if (!motionAllowed) {
    progress.value = 1
    return
  }
  progress.value = 0
  timer = setTimeout(() => {
    const startedAt = Date.now()
    function advance() {
      const elapsed = Math.min((Date.now() - startedAt) / 1200, 1)
      progress.value = standardEase(elapsed)
      timer = elapsed < 1 ? setTimeout(advance, 32) : undefined
    }
    advance()
  }, 220)
}, { immediate: true })
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <view class="flex flex-col gap-ctxa-4">
    <view class="flex items-center gap-ctxa-2 text-[14px] text-ctxa-ink-secondary" role="status">
      <view class="h-[8px] w-[8px] flex-none rounded-ctxa-round" :class="overall.state === 'reached' ? 'bg-ctxa-positive' : 'bg-ctxa-accent'" aria-hidden="true" />
      <text>{{ status }}</text>
    </view>
    <view class="flex items-center gap-ctxa-4">
      <view class="relative h-[140px] w-[140px] flex flex-none items-center justify-center" :aria-label="`剩余 ${remaining} 题`">
        <view v-for="tick in ticks" :key="tick.index" class="plan-info__tick absolute" :class="{ 'plan-info__tick--long': tick.long }" :style="{ transform: `rotate(${tick.turn}deg) translateY(-66px)` }" />
        <CtxaGoalRing :ratio="questions.ratio * progress" :size="118" :stroke="5" instant>
          <text class="text-[40px] text-ctxa-ink font-700 leading-none tracking-[-0.03em] tabular-nums">
            {{ animatedRemaining }}
          </text>
          <text class="mt-ctxa-1 text-[12px] text-ctxa-ink-tertiary">
            剩余题数
          </text>
        </CtxaGoalRing>
      </view>
      <view class="min-w-0 flex flex-1 flex-col">
        <view v-for="row in rows" :key="row.key" class="min-h-[48px] flex flex-col justify-center gap-ctxa-1 border-0 border-b border-ctxa-line border-solid py-ctxa-2" :aria-label="`${row.label}，${row.value} / ${row.target} ${row.unit}${row.reached ? '，已完成' : ''}`">
          <text class="text-[12px] text-ctxa-ink-tertiary">
            {{ row.key === 'questions' ? '答题进度' : row.label }}
          </text>
          <view class="flex items-baseline gap-ctxa-1 tabular-nums">
            <text class="text-ctxa-ink font-700 leading-none" :class="row.key === 'questions' ? 'text-[32px]' : 'text-[18px]'">
              {{ row.value }}
            </text>
            <text class="text-[14px] text-ctxa-ink-secondary">
              / {{ row.target }} {{ row.unit }}
            </text>
          </view>
        </view>
      </view>
    </view>
    <view class="border-0 border-t border-ctxa-line border-solid pt-ctxa-4" :aria-busy="summaryLoading ? 'true' : 'false'">
      <view class="flex gap-ctxa-3">
        <view v-for="item in statistics" :key="item.label" class="min-w-0 flex flex-1 flex-col gap-ctxa-2" :aria-label="`${item.label}，${summaryLoading ? '正在读取' : item.value}`">
          <text class="text-[14px] text-ctxa-ink-secondary">
            {{ item.label }}
          </text>
          <view v-if="summaryLoading" class="h-[28px] flex items-center" aria-hidden="true">
            <view class="h-[18px] w-[44px] rounded-ctxa-xs bg-ctxa-surface-strong" />
          </view>
          <text v-else class="ctxa-content-reveal text-[20px] text-ctxa-ink font-700 leading-[28px] tabular-nums">
            {{ item.value }}
          </text>
        </view>
      </view>
      <view v-if="summaryError" class="min-h-[44px] flex items-center justify-between gap-ctxa-3" role="status">
        <text class="text-[14px] text-ctxa-ink-secondary">
          今日统计暂不可用
        </text>
        <view class="min-h-[44px] flex items-center text-[14px] text-ctxa-accent-strong" role="button" tabindex="0" aria-label="重新读取今日统计" @tap="emit('retry')">
          重试
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.plan-info__tick {
  top: 50%;
  left: 50%;
  width: 1.5px;
  height: 4px;
  margin: -2px 0 0 -0.75px;
  border-radius: 1px;
  background: var(--ctxa-line-strong);
}

.plan-info__tick--long {
  height: 7px;
  margin-top: -3.5px;
}
</style>
