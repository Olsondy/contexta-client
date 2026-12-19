<script setup lang="ts">
import { computed } from 'vue'
import { describeDailyGoalCard } from '@/domain/daily-goal'
import CtxaGoalRing from './GoalRing.vue'

// Today's goal on the answer page (ADR 0028): a 20px ring at the end of the progress row with a 44px
// tap area that adds no row height, shown only while a goal is set. It fills and bounces once when
// the goal is crossed; a tap asks the page to show today's goal, which is set on 今日.

interface DailyProgress {
  goalQuestionCount: number | null
  handledQuestionCount: number
  goalReached: boolean
}

const props = defineProps<{
  /** Today's progress. */
  daily?: DailyProgress
  /** Changes once per crossing to play the bounce. */
  celebrate?: number | null
}>()

const emit = defineEmits<{
  open: []
}>()

const card = computed(() => props.daily ? describeDailyGoalCard(props.daily) : null)
</script>

<template>
  <view
    v-if="card && card.state !== 'no-goal'"
    class="ctxa-daily-goal__press ctxa-daily-goal__ring relative h-[44px] w-[44px] flex flex-none items-center justify-center"
    role="button"
    tabindex="0"
    :aria-label="card.label"
    @tap="emit('open')"
  >
    <!-- The ring stays mounted so it fills first; alternating animation names restart the bounce. -->
    <view :class="celebrate ? `ctxa-daily-goal__bounce ctxa-daily-goal__bounce--${celebrate % 2 ? 'a' : 'b'}` : ''">
      <CtxaGoalRing :ratio="card.ratio" :reached="card.state === 'reached'" :size="20" :stroke="2.5" />
    </view>
  </view>
</template>

<style scoped>
.ctxa-daily-goal__press {
  cursor: pointer;
  transition: opacity 120ms var(--ctxa-ease);
}

.ctxa-daily-goal__press:active {
  opacity: 0.72;
}

.ctxa-daily-goal__press:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}

/* The 44px tap area reaches past the 20px ring without adding to the progress row's height. */
.ctxa-daily-goal__ring {
  margin: -12px -12px -12px -6px;
}

/* Crossing today's goal: the ring fills first, then bounces once from and back to its resting size,
   so nothing jumps before or after. */
.ctxa-daily-goal__bounce--a {
  animation: ctxa-daily-goal-bounce-a 420ms cubic-bezier(0.16, 1, 0.3, 1) 380ms;
}

.ctxa-daily-goal__bounce--b {
  animation: ctxa-daily-goal-bounce-b 420ms cubic-bezier(0.16, 1, 0.3, 1) 380ms;
}

@keyframes ctxa-daily-goal-bounce-a {
  0% { transform: scale(1) rotate(0deg); }
  30% { transform: scale(0.82) rotate(-8deg); }
  70% { transform: scale(1.15) rotate(3deg); }
  100% { transform: scale(1) rotate(0deg); }
}

@keyframes ctxa-daily-goal-bounce-b {
  0% { transform: scale(1) rotate(0deg); }
  30% { transform: scale(0.82) rotate(-8deg); }
  70% { transform: scale(1.15) rotate(3deg); }
  100% { transform: scale(1) rotate(0deg); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-daily-goal__bounce--a,
  .ctxa-daily-goal__bounce--b {
    animation: none;
  }
}
</style>
