<script setup lang="ts">
defineProps<{ label: string, status?: 'idle' | 'loading' | 'playing', prominent?: boolean }>()
const emit = defineEmits<{ play: [] }>()

interface AudioTouchEvent {
  touches?: Array<{ clientX: number, clientY: number }>
  changedTouches?: Array<{ clientX: number, clientY: number }>
}

let touchStart: { x: number, y: number } | undefined
let touchMoved = false
let ignoreTapUntil = 0

function onTouchStart(event: AudioTouchEvent) {
  const point = event.touches?.[0]
  touchStart = point ? { x: point.clientX, y: point.clientY } : undefined
  touchMoved = false
}

function onTouchMove(event: AudioTouchEvent) {
  const point = event.touches?.[0]
  if (point && touchStart && (Math.abs(point.clientX - touchStart.x) > 8 || Math.abs(point.clientY - touchStart.y) > 8))
    touchMoved = true
}

function onTouchEnd(event: AudioTouchEvent) {
  const point = event.changedTouches?.[0]
  const moved = point && touchStart && (Math.abs(point.clientX - touchStart.x) > 8 || Math.abs(point.clientY - touchStart.y) > 8)
  if (touchStart) {
    ignoreTapUntil = Date.now() + 500
    if (!touchMoved && !moved)
      emit('play')
  }
  touchStart = undefined
}

function onTouchCancel() {
  touchStart = undefined
}

function onTap() {
  if (Date.now() >= ignoreTapUntil)
    emit('play')
}
</script>

<template>
  <view
    class="ctxa-audio-play ctxa-press h-[44px] w-[44px] flex flex-none items-center justify-center text-ctxa-accent-strong"
    role="button"
    tabindex="0"
    :aria-label="status === 'playing' || status === 'loading' ? `停止${label.slice(2)}` : label"
    :aria-busy="status === 'loading'"
    @tap.stop="onTap"
    @touchstart.stop="onTouchStart"
    @touchmove.stop="onTouchMove"
    @touchend.stop="onTouchEnd"
    @touchcancel.stop="onTouchCancel"
  >
    <view v-if="status === 'playing'" class="ctxa-audio-play__icon ctxa-press__icon relative" :class="prominent ? 'h-[28px] w-[28px]' : 'h-[22px] w-[22px]'" aria-hidden="true">
      <view class="ctxa-audio-play__slice ctxa-audio-play__speaker absolute bottom-0 left-0 top-0 w-[64%] overflow-hidden">
        <view class="ctxa-audio-play__image i-hugeicons-volume-high absolute left-0 top-0" :class="prominent ? 'h-[28px] w-[28px]' : 'h-[22px] w-[22px]'" />
      </view>
      <view class="ctxa-audio-play__slice ctxa-audio-play__wave ctxa-audio-play__wave--inner absolute bottom-0 left-[64%] top-0 w-[15%] overflow-hidden">
        <view class="ctxa-audio-play__image ctxa-audio-play__image--inner i-hugeicons-volume-high absolute left-0 top-0" :class="prominent ? 'h-[28px] w-[28px]' : 'h-[22px] w-[22px]'" />
      </view>
      <view class="ctxa-audio-play__slice ctxa-audio-play__wave ctxa-audio-play__wave--outer absolute bottom-0 left-[79%] top-0 w-[21%] overflow-hidden">
        <view class="ctxa-audio-play__image ctxa-audio-play__image--outer i-hugeicons-volume-high absolute left-0 top-0" :class="prominent ? 'h-[28px] w-[28px]' : 'h-[22px] w-[22px]'" />
      </view>
    </view>
    <view v-else class="ctxa-press__icon i-hugeicons-volume-high" :class="prominent ? 'h-[28px] w-[28px]' : 'h-[22px] w-[22px]'" aria-hidden="true" />
  </view>
</template>

<style scoped>
/* Each slice shows its part of one icon, shifted back by the slice offset. */
.ctxa-audio-play__image--inner { transform: translateX(-64%); }
.ctxa-audio-play__image--outer { transform: translateX(-79%); }

.ctxa-audio-play__wave {
  animation: audio-wave 800ms ease-in-out infinite alternate;
}

.ctxa-audio-play__wave--outer { animation-delay: 200ms; }

@keyframes audio-wave {
  from { opacity: 0.2; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-audio-play__wave { animation: none; }
}

.ctxa-audio-play:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: -2px;
}
</style>
