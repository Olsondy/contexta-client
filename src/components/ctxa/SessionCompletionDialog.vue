<script setup lang="ts">
import type { LevelUpDescription } from '@/domain/account-level'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import type { SessionSummary } from '@/domain/session-summary'
import { useCountUp } from '@/composables/useCountUp'
import { resolveBuddyPeekCorner } from '@/domain/buddy/motion'
import { playHaptic } from '@/services/haptics'

const props = defineProps<{
  open: boolean
  word: string
  summary: SessionSummary
  bundle: BuddyBundle | null
  animated: boolean
  returning: boolean
  nextLabel: string
  nextLoading: boolean
  /** The level reached in this session; null leaves the block out. */
  levelUp: LevelUpDescription | null
}>()
const emit = defineEmits<{ close: [], return: [], again: [] }>()
const rewards = computed(() => props.summary.facts.filter(fact => fact.key === 'xp' || fact.key === 'points'))
const duration = computed(() => props.summary.facts.find(fact => fact.key === 'time')?.value)
const speech = computed(() => props.summary.status === '复习已完成' ? '又陪你复习了一遍。' : '又陪你学完一个词。')
const buddyFailed = ref(false)
const buddyReady = ref(false)
const showBuddy = computed(() => Boolean(props.bundle) && !buddyFailed.value)
const buddyOnLeft = computed(() => props.bundle && resolveBuddyPeekCorner(props.bundle) === 'left')
// Deterministic particles match the approved prototype; this is presentation only.
const confetti = Array.from({ length: 24 }, (_, i) => ({
  'left': `${3 + (i * 37 % 94)}%`,
  'width': `${i % 3 === 0 ? 5 : 8}px`,
  'height': `${i % 3 === 0 ? 22 : 10}px`,
  'background': ['#a99acb', '#78cbb8', '#e7b77b', '#83c9d8'][i % 4],
  '--drift': `${(i % 2 ? 1 : -1) * (12 + i % 4 * 7)}px`,
  '--turn': `${i % 2 ? 480 : -420}deg`,
  'animationDelay': `${i % 8 * 110}ms`,
  'animationDuration': `${2200 + i % 5 * 180}ms`,
}))
let motionAllowed = true
// #ifdef H5
motionAllowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif
const xpCount = useCountUp({ motionAllowed })
const pointsCount = useCountUp({ motionAllowed })
const counts = [{ key: 'xp', counter: xpCount }, { key: 'points', counter: pointsCount }] as const
function grantedAmount(key: 'xp' | 'points') {
  return Number(rewards.value.find(fact => fact.key === key)?.value.slice(1) ?? 0)
}
function shownReward(key: string) {
  return `+${(key === 'xp' ? xpCount : pointsCount).displayed.value ?? 0}`
}

// The gains start once the card has landed: numbers count up, then the old level fills and gives way
// to the new one. Reopening and reduced motion show the result at once.
const CARD_LANDS_MS = 620
const BAR_FILL_MS = 460
const levelReached = ref(false)
const levelPopped = ref(false)
const barRatio = ref(0)
const barInstant = ref(true)
const showBar = computed(() => props.levelUp !== null && (props.levelUp.fromRatio !== null || props.levelUp.toRatio !== null))
let gainTimers: ReturnType<typeof setTimeout>[] = []
function stopGains() {
  gainTimers.forEach(clearTimeout)
  gainTimers = []
}
function reachLevel() {
  levelReached.value = true
  playHaptic('milestone')
}
watch(() => [props.open, props.animated] as const, ([open, animated]) => {
  stopGains()
  // Keep what is shown while the dialog plays its exit.
  if (!open)
    return
  const level = props.levelUp
  if (!animated || !motionAllowed) {
    counts.forEach(({ key, counter }) => counter.countTo(grantedAmount(key), grantedAmount(key)))
    barInstant.value = true
    barRatio.value = level?.toRatio ?? 1
    levelPopped.value = false
    if (level && animated)
      reachLevel()
    levelReached.value = level !== null
    return
  }
  counts.forEach(({ counter }) => counter.countTo(0, 0))
  levelReached.value = false
  levelPopped.value = false
  barInstant.value = true
  barRatio.value = level?.fromRatio ?? 0
  gainTimers.push(setTimeout(() => {
    counts.forEach(({ key, counter }) => counter.countTo(grantedAmount(key), 0))
    if (!level)
      return
    barInstant.value = false
    if (level.fromRatio === null) {
      barRatio.value = level.toRatio ?? 0
      levelPopped.value = true
      reachLevel()
      return
    }
    barRatio.value = 1
    gainTimers.push(setTimeout(() => {
      levelPopped.value = true
      reachLevel()
      if (level.toRatio === null)
        return
      // Empty the bar without motion first, then fill it to the new level's progress.
      barInstant.value = true
      barRatio.value = 0
      gainTimers.push(setTimeout(() => {
        barInstant.value = false
        barRatio.value = level.toRatio!
      }, 60))
    }, BAR_FILL_MS + 40))
  }, CARD_LANDS_MS))
}, { immediate: true })
onUnmounted(stopGains)
let buddyTimer: ReturnType<typeof setTimeout> | undefined

watch(() => [props.open, props.bundle, props.animated] as const, ([open]) => {
  clearTimeout(buddyTimer)
  // Leave the buddy in place while the dialog plays its exit.
  if (!open)
    return
  buddyFailed.value = false
  buddyReady.value = false
  if (!props.animated) {
    buddyReady.value = true
    return
  }
  buddyTimer = setTimeout(() => {
    buddyReady.value = true
  }, 580)
}, { immediate: true })
onUnmounted(() => clearTimeout(buddyTimer))
</script>

<template>
  <CtxaDialog
    :open="open"
    :title="summary.title"
    :animated="animated"
    entrance="completion"
    :layout-key="showBuddy ? 'buddy' : 'alone'"
    flush
    close-label="关闭收获，回看本题"
    @close="emit('close')"
  >
    <view class="ctxa-session-completion" :class="{ 'ctxa-session-completion--animated': animated }" @touchmove.stop.prevent>
      <view
        class="relative box-border overflow-hidden px-ctxa-6 pt-[30px]"
        :class="showBuddy ? 'min-h-[304px]' : 'min-h-[210px]'"
      >
        <text class="ctxa-type-word ctxa-session-completion__word relative z-1 block break-all text-center text-[46px] text-ctxa-ink font-700 leading-[1.14] tracking-[-0.025em]">
          {{ word }}
        </text>
        <text v-if="duration" class="relative z-1 mt-[10px] block text-center text-[16px] text-ctxa-ink-secondary leading-[1.5] tabular-nums">
          练习时间 · {{ duration }}
        </text>
        <view
          v-if="rewards.length"
          class="absolute bottom-[30px] z-1 flex flex-col gap-[7px] text-[16px] text-ctxa-ink-secondary"
          :class="!showBuddy ? 'left-0 right-0 items-center' : buddyOnLeft ? 'right-[26px] items-start' : 'left-[26px] items-start'"
        >
          <view v-for="fact in rewards" :key="fact.key" :aria-label="`${fact.label} ${fact.value}`" class="flex items-baseline gap-ctxa-1 whitespace-nowrap">
            <!-- The final width is held from the start, so counting moves nothing beside it. -->
            <text class="text-right text-[24px] text-ctxa-accent-strong font-700 tabular-nums" :style="{ minWidth: `${fact.value.length}ch` }">
              {{ shownReward(fact.key) }}
            </text>
            <text>{{ fact.key === 'xp' ? 'XP' : '积分' }}</text>
          </view>
        </view>
        <view v-if="showBuddy" class="pointer-events-none absolute bottom-0 left-0 right-0 h-[182px]">
          <CtxaBuddyPeek v-if="buddyReady" :bundle="bundle" :size="154" :animate="animated" :active="open" :interactive="false" :idle="false" @failed="buddyFailed = true" />
        </view>
        <view
          v-if="showBuddy"
          class="ctxa-session-completion__speech pointer-events-none absolute bottom-[140px] z-2 box-border max-w-[196px] border border-ctxa-line rounded-[14px] border-solid bg-ctxa-surface-strong px-[12px] py-[10px] text-[16px] text-ctxa-ink leading-[1.4]"
          :class="buddyOnLeft ? 'left-[14px]' : 'right-[14px]'"
        >
          <text>{{ speech }}</text>
          <view class="ctxa-session-completion__tail absolute bottom-[-10px]" :class="buddyOnLeft ? 'left-[53px]' : 'right-[53px]'" aria-hidden="true" />
        </view>
      </view>
      <view v-if="levelUp" class="px-ctxa-6 pt-ctxa-4" role="img" :aria-label="`升到 Lv ${levelUp.to}${levelUp.detail ? `，${levelUp.detail}` : ''}`">
        <view class="flex items-baseline justify-between gap-ctxa-3">
          <view class="ctxa-session-completion__level text-[20px] text-ctxa-ink font-700 tabular-nums" :class="{ 'ctxa-session-completion__level--popped': levelPopped }">
            Lv {{ levelReached ? levelUp.to : levelUp.from }}
          </view>
          <text class="text-[14px] text-ctxa-accent-strong font-700" :class="levelReached ? 'opacity-100' : 'opacity-0'">
            升级了
          </text>
        </view>
        <view v-if="showBar" class="mt-ctxa-2 h-[8px] overflow-hidden rounded-ctxa-round bg-ctxa-surface-strong">
          <view
            class="ctxa-session-completion__bar h-full w-full rounded-ctxa-round bg-ctxa-accent"
            :class="{ 'ctxa-session-completion__bar--instant': barInstant }"
            :style="{ transform: `translateX(${(barRatio - 1) * 100}%)` }"
          />
        </view>
        <text v-if="levelUp.detail" class="mt-ctxa-2 block text-[14px] text-ctxa-ink-secondary leading-[1.5]" :class="levelReached ? 'opacity-100' : 'opacity-0'">
          {{ levelUp.detail }}
        </text>
      </view>
      <view class="flex gap-[10px] p-ctxa-5">
        <view class="min-w-0 flex-1">
          <CtxaButton variant="secondary" :disabled="returning" style="--ctxa-button-padding: 8px; background: var(--ctxa-surface-strong); border-color: transparent;" @click="emit('return')">
            返回继续选词
          </CtxaButton>
        </view>
        <view class="min-w-0 flex-1">
          <CtxaButton :loading="returning || nextLoading" style="--ctxa-button-padding: 8px;" @click="emit('again')">
            {{ nextLabel }}
          </CtxaButton>
        </view>
      </view>
    </view>
    <template #overlay="{ height }">
      <view v-if="open && animated && height" class="ctxa-session-completion-confetti pointer-events-none absolute left-0 right-0 top-0 z-4 overflow-hidden" :style="{ height: `${height}px` }" aria-hidden="true">
        <view v-for="(particle, index) in confetti" :key="index" class="ctxa-session-completion-confetti__piece absolute top-[-5%] rounded-[2px] opacity-0" :style="particle" />
      </view>
    </template>
  </CtxaDialog>
</template>

<style>
/* Cross-platform keyframes match the approved prototype, including its bounded fall. */
.ctxa-session-completion-confetti__piece { animation-name: ctxa-session-completion-confetti; animation-timing-function: linear; animation-fill-mode: both; }
@keyframes ctxa-session-completion-confetti {
  0% { top: -5%; opacity: 0; transform: translateX(0) rotate(0deg); }
  8% { opacity: 1; }
  45% { transform: translateX(var(--drift)) rotate(200deg); }
  78% { opacity: 1; }
  100% { top: 100%; opacity: 0; transform: translateX(0) rotate(var(--turn)); }
}
@media (max-width: 360px) { .ctxa-session-completion__word { font-size: 39px; } }
@media (prefers-reduced-motion: reduce) { .ctxa-session-completion-confetti { display: none; } }
.ctxa-session-completion--animated .ctxa-session-completion__speech { animation: ctxa-completion-speech 220ms 1500ms ease-out both; }
@keyframes ctxa-completion-speech {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .ctxa-session-completion--animated .ctxa-session-completion__speech { animation: none; }
}
</style>

<style scoped>
.ctxa-session-completion__bar {
  transition: transform 460ms cubic-bezier(0.16, 1, 0.3, 1);
}

.ctxa-session-completion__bar--instant {
  transition: none;
}

.ctxa-session-completion__level {
  transform-origin: left center;
}

.ctxa-session-completion__level--popped {
  animation: ctxa-completion-level 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes ctxa-completion-level {
  32% { transform: scale(1.28); }
  58% { transform: scale(0.92); }
}

/* Two border triangles join the outline and cover the bubble's bottom seam without transforms. */
/* scoped: the outline triangle and its ::after fill are one drawing, so their borders stay side by side. */
.ctxa-session-completion__tail {
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 10px 10px 0;
  border-color: var(--ctxa-line) transparent transparent;
}
.ctxa-session-completion__tail::after {
  content: '';
  position: absolute;
  left: -9px;
  top: -11px;
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 9px 9px 0;
  border-color: var(--ctxa-surface-strong) transparent transparent;
}
</style>
