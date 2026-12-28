<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// Today's goal ring, shared by every daily-goal form. WXML cannot carry inline SVG, so the arc is two
// clipped half-circles whose rotation follows the ratio; both sides of the mini program and H5 draw
// the same geometry from the theme tokens. Reached goals also show a tick, so the state never relies
// on color alone. The caller owns the accessible name; the ring itself is decorative.

const props = withDefaults(defineProps<{
  /** 0–1 share of today's goal. */
  ratio: number
  reached?: boolean
  /** Outer edge in px. */
  size?: number
  /** Arc width in px. */
  stroke?: number
  /** The caller animates `ratio` itself, so the arc follows without its own transition. */
  instant?: boolean
  /** Changes once per crossing to play the bounce. */
  celebrate?: number | null
}>(), {
  reached: false,
  instant: false,
  celebrate: null,
  size: 40,
  stroke: 4,
})

defineSlots<{
  /** Centre content, e.g. the drawer's count; replaces the reached tick. */
  default?: () => unknown
}>()

const clamped = computed(() => Math.min(1, Math.max(0, props.ratio)))
// Each half turns from -135deg (hidden in the other half) to 45deg (its half fully drawn).
const rightTurn = computed(() => -135 + Math.min(clamped.value, 0.5) * 360)
const leftTurn = computed(() => -135 + Math.max(clamped.value - 0.5, 0) * 360)
const tickSize = computed(() => Math.round(props.size * 0.45))

// Crossing the halfway point, the second half waits for the first so the arc stays continuous.
const HALF_DELAY_MS = 280
const leftDelay = ref(0)
const rightDelay = ref(0)
watch(clamped, (next, previous) => {
  leftDelay.value = previous < 0.5 && next > 0.5 ? HALF_DELAY_MS : 0
  rightDelay.value = previous > 0.5 && next < 0.5 ? HALF_DELAY_MS : 0
})
</script>

<template>
  <view
    class="ctxa-goal-ring relative flex flex-none items-center justify-center"
    :class="[
      { 'ctxa-goal-ring--full': reached || clamped >= 1, 'ctxa-goal-ring--instant': instant },
      // The ring stays mounted so it fills first; alternating animation names restart the bounce.
      celebrate ? `ctxa-goal-ring__bounce--${celebrate % 2 ? 'a' : 'b'}` : '',
    ]"
    :style="{ 'width': `${size}px`, 'height': `${size}px`, '--ctxa-goal-ring-stroke': `${stroke}px` }"
    aria-hidden="true"
  >
    <view class="ctxa-goal-ring__track" />
    <view class="ctxa-goal-ring__half ctxa-goal-ring__half--right">
      <view
        class="ctxa-goal-ring__arc ctxa-goal-ring__arc--right"
        :class="{ 'ctxa-goal-ring__arc--empty': clamped === 0 }"
        :style="{ transform: `rotate(${rightTurn}deg)`, transitionDelay: `${rightDelay}ms` }"
      />
    </view>
    <view class="ctxa-goal-ring__half ctxa-goal-ring__half--left">
      <view
        class="ctxa-goal-ring__arc ctxa-goal-ring__arc--left"
        :class="{ 'ctxa-goal-ring__arc--empty': clamped <= 0.5 }"
        :style="{ transform: `rotate(${leftTurn}deg)`, transitionDelay: `${leftDelay}ms` }"
      />
    </view>
    <view class="relative flex flex-col items-center justify-center">
      <slot>
        <view
          v-if="reached"
          class="i-hugeicons-tick-02 text-ctxa-accent-strong"
          :style="{ width: `${tickSize}px`, height: `${tickSize}px` }"
        />
      </slot>
    </view>
  </view>
</template>

<style scoped>
/* Rotated borders and clipped halves have no UnoCSS equivalent that holds on both platforms. */
.ctxa-goal-ring__track,
.ctxa-goal-ring__arc {
  position: absolute;
  top: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: var(--ctxa-goal-ring-stroke) solid transparent;
}

.ctxa-goal-ring__track {
  left: 0;
  border-color: var(--ctxa-line-strong);
}

.ctxa-goal-ring__half {
  position: absolute;
  top: 0;
  width: 50%;
  height: 100%;
  overflow: hidden;
}

.ctxa-goal-ring__half--right {
  right: 0;
}

.ctxa-goal-ring__half--left {
  left: 0;
}

.ctxa-goal-ring__arc {
  width: 200%;
  transition: transform 560ms cubic-bezier(0.16, 1, 0.3, 1), border-color 240ms var(--ctxa-ease), opacity 120ms linear;
}

/* Top and right borders draw the right half at 45deg; bottom and left draw the left half. */
.ctxa-goal-ring__arc--right {
  right: 0;
  border-top-color: var(--ctxa-accent);
  border-right-color: var(--ctxa-accent);
}

.ctxa-goal-ring__arc--left {
  left: 0;
  border-bottom-color: var(--ctxa-accent);
  border-left-color: var(--ctxa-accent);
}

.ctxa-goal-ring--instant .ctxa-goal-ring__arc {
  transition: none;
}

/* A parked arc would leave a hairline on the clip edge. */
.ctxa-goal-ring__arc--empty {
  opacity: 0;
}

.ctxa-goal-ring--full .ctxa-goal-ring__arc--right {
  border-top-color: var(--ctxa-accent-strong);
  border-right-color: var(--ctxa-accent-strong);
}

.ctxa-goal-ring--full .ctxa-goal-ring__arc--left {
  border-bottom-color: var(--ctxa-accent-strong);
  border-left-color: var(--ctxa-accent-strong);
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-goal-ring__arc {
    transition: none;
  }
}

/* Crossing today's goal: the ring fills first, then bounces once from and back to its resting size,
   so nothing jumps before or after. */
.ctxa-goal-ring__bounce--a {
  animation: ctxa-goal-ring-bounce-a 420ms cubic-bezier(0.16, 1, 0.3, 1) 380ms;
}

.ctxa-goal-ring__bounce--b {
  animation: ctxa-goal-ring-bounce-b 420ms cubic-bezier(0.16, 1, 0.3, 1) 380ms;
}

@keyframes ctxa-goal-ring-bounce-a {
  0% { transform: scale(1) rotate(0deg); }
  30% { transform: scale(0.82) rotate(-8deg); }
  70% { transform: scale(1.15) rotate(3deg); }
  100% { transform: scale(1) rotate(0deg); }
}

@keyframes ctxa-goal-ring-bounce-b {
  0% { transform: scale(1) rotate(0deg); }
  30% { transform: scale(0.82) rotate(-8deg); }
  70% { transform: scale(1.15) rotate(3deg); }
  100% { transform: scale(1) rotate(0deg); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-goal-ring__bounce--a,
  .ctxa-goal-ring__bounce--b {
    animation: none;
  }
}
</style>
