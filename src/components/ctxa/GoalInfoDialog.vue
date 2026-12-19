<script setup lang="ts">
import type { WeekQuestionChart } from '@/domain/learning-activity'
import { describeGoalInfo, goalInfoRemainingAt, standardEase } from '@/domain/daily-goal'

// 今日目标 on the answer page (ADR 0028): read-only. Once the dialog has settled the ring draws for
// 1.2s on the standard curve while the remaining count runs down with it; the goal is set on 今日.
// WXML cannot carry inline SVG, so the ring is the shared two-half ring driven frame by frame.

const props = defineProps<{
  open: boolean
  daily: {
    goalQuestionCount: number | null
    handledQuestionCount: number
    goalReached: boolean
  } | null
  /** Name of the wordbook being practised. */
  wordbookTitle: string
  /** Last seven days; null hides the record. */
  week: WeekQuestionChart | null
}>()

const emit = defineEmits<{
  close: []
}>()

// Matches the dialog shell's entrance.
const SETTLE_MS = 220
const DRAW_MS = 1200
const FRAME_MS = 32
const TICKS = Array.from({ length: 12 }, (_, index) => ({ index, long: index % 3 === 0, turn: index * 30 }))

let motionAllowed = true
// #ifdef H5
motionAllowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif

const info = computed(() => props.daily ? describeGoalInfo(props.daily) : null)
// 0 → 1 while the ring draws.
const progress = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined

const ringRatio = computed(() => (info.value?.ratio ?? 0) * progress.value)
const remaining = computed(() => info.value ? goalInfoRemainingAt(info.value, progress.value) : 0)

function draw() {
  const startedAt = Date.now()
  function advance() {
    const elapsed = Math.min((Date.now() - startedAt) / DRAW_MS, 1)
    progress.value = standardEase(elapsed)
    timer = elapsed < 1 ? setTimeout(advance, FRAME_MS) : undefined
  }
  advance()
}

watch(() => [props.open, info.value?.ratio, info.value?.remaining] as const, ([open]) => {
  clearTimeout(timer)
  // Keep the settled state while the dialog plays its exit.
  if (!open)
    return
  if (!motionAllowed) {
    progress.value = 1
    return
  }
  progress.value = 0
  timer = setTimeout(draw, SETTLE_MS)
}, { immediate: true })
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <CtxaDialog
    v-if="info"
    :open="open"
    :title="week ? `${info.label}，近 7 天达标 ${week.reachedDays} 天` : info.label"
    heading="今日目标"
    @close="emit('close')"
  >
    <template #subheading>
      <view
        class="flex items-center gap-ctxa-2 text-[14px]"
        :class="info.done ? 'text-ctxa-ink font-700' : 'text-ctxa-ink-secondary'"
      >
        <view class="h-[8px] w-[8px] flex-none rounded-ctxa-round" :class="info.done ? 'bg-ctxa-positive' : 'bg-ctxa-accent'" />
        <text>{{ info.statusText }}</text>
      </view>
    </template>
    <view class="flex flex-col gap-ctxa-5" aria-hidden="true">
      <view class="flex items-center gap-ctxa-5">
        <view class="relative h-[140px] w-[140px] flex flex-none items-center justify-center">
          <view
            v-for="tick in TICKS"
            :key="tick.index"
            class="goal-info__tick absolute"
            :class="{ 'goal-info__tick--long': tick.long }"
            :style="{ transform: `rotate(${tick.turn}deg) translateY(-66px)` }"
          />
          <CtxaGoalRing :ratio="ringRatio" :size="118" :stroke="5" instant>
            <text class="text-[40px] text-ctxa-ink font-700 leading-none tracking-[-0.03em] tabular-nums">
              {{ remaining }}
            </text>
            <text class="mt-ctxa-1 text-[12px] text-ctxa-ink-tertiary">
              剩余题数
            </text>
          </CtxaGoalRing>
        </view>

        <view class="min-w-0 flex flex-1 flex-col">
          <view class="flex flex-col gap-ctxa-1 pb-ctxa-3">
            <text class="text-[12px] text-ctxa-ink-tertiary">
              每日目标
            </text>
            <view class="flex items-baseline gap-ctxa-1 tabular-nums">
              <text class="text-[40px] text-ctxa-ink font-700 leading-none tracking-[-0.03em]">
                {{ info.goal }}
              </text>
              <text class="text-[15px] text-ctxa-ink-secondary font-700">
                题
              </text>
            </view>
          </view>
          <view class="min-h-[40px] flex items-center justify-between gap-ctxa-2 border-0 border-t border-ctxa-line border-solid">
            <text class="flex-none text-[12px] text-ctxa-ink-tertiary">
              当前词本
            </text>
            <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[14px] text-ctxa-ink font-700">
              {{ wordbookTitle }}
            </text>
          </view>
          <view class="min-h-[40px] flex items-center justify-between gap-ctxa-2 border-0 border-t border-ctxa-line border-solid">
            <text class="flex-none text-[12px] text-ctxa-ink-tertiary">
              今日已练
            </text>
            <text class="text-[14px] text-ctxa-ink font-700 tabular-nums">
              {{ info.handled }} 题
            </text>
          </view>
        </view>
      </view>

      <!-- The Server's own verdict per day; never recomputed against today's goal. -->
      <view v-if="week" class="mx-[-20px] border-0 border-t border-ctxa-line border-solid px-ctxa-5 pt-ctxa-4">
        <view class="mb-ctxa-3 flex justify-between text-[12px] text-ctxa-ink-tertiary tabular-nums">
          <text>近 7 天</text>
          <text>达标 {{ week.reachedDays }} 天</text>
        </view>
        <view class="flex">
          <view v-for="bar in week.bars" :key="bar.key" class="flex flex-1 flex-col items-center gap-[6px]">
            <view
              class="box-border h-[26px] w-[26px] flex items-center justify-center rounded-ctxa-round"
              :class="bar.reached ? 'bg-ctxa-surface-muted text-ctxa-accent-strong' : 'border-[1.5px] border-ctxa-line-strong border-solid'"
            >
              <view v-if="bar.reached" class="i-hugeicons-tick-02 h-[13px] w-[13px]" />
            </view>
            <text class="text-[11px]" :class="bar.isToday ? 'text-ctxa-ink font-700' : 'text-ctxa-ink-tertiary'">
              {{ bar.label }}
            </text>
          </view>
        </view>
      </view>
    </view>
  </CtxaDialog>
</template>

<style scoped>
/* Twelve ticks turned around the ring's centre; every third one is longer. */
.goal-info__tick {
  top: 50%;
  left: 50%;
  width: 1.5px;
  height: 4px;
  margin: -2px 0 0 -0.75px;
  border-radius: 1px;
  background: var(--ctxa-line-strong);
}

.goal-info__tick--long {
  height: 7px;
  margin-top: -3.5px;
}
</style>
