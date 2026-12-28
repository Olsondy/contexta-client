<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatLikeCount, likeAccessibleLabel } from '@/domain/card-reading-like'

const props = defineProps<{
  count: number | null
  liked: boolean
  disabled?: boolean
  /** In a row of plain icons (ADR 0042 source row): no pill, the icon matches the 22px play icon. */
  plain?: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()
// The 44px hit area sits 6px below the 28px pill and reaches 10px above it, so it fits the
// 6px of card padding underneath.

interface LikeTouchEvent {
  touches?: Array<{ clientX: number, clientY: number }>
  changedTouches?: Array<{ clientX: number, clientY: number }>
}

const label = computed(() => formatLikeCount(props.count ?? 0))
const accessibleLabel = computed(() => likeAccessibleLabel({ count: props.count, likedByMe: props.liked }))
// Pops only after the learner's own tap, not when a loaded state is already liked.
const popped = ref(false)

let touchStart: { x: number, y: number } | undefined
let touchMoved = false
let ignoreTapUntil = 0

function activate() {
  if (props.disabled)
    return
  popped.value = !props.liked
  emit('toggle')
}

function moved(point: { clientX: number, clientY: number } | undefined) {
  return Boolean(point && touchStart && (Math.abs(point.clientX - touchStart.x) > 8 || Math.abs(point.clientY - touchStart.y) > 8))
}

function onTouchStart(event: LikeTouchEvent) {
  const point = event.touches?.[0]
  touchStart = point ? { x: point.clientX, y: point.clientY } : undefined
  touchMoved = false
}

function onTouchMove(event: LikeTouchEvent) {
  if (moved(event.touches?.[0]))
    touchMoved = true
}

function onTouchEnd(event: LikeTouchEvent) {
  if (touchStart) {
    ignoreTapUntil = Date.now() + 500
    if (!touchMoved && !moved(event.changedTouches?.[0]))
      activate()
  }
  touchStart = undefined
}

function onTouchCancel() {
  touchStart = undefined
}

function onTap() {
  if (Date.now() >= ignoreTapUntil)
    activate()
}
</script>

<template>
  <view
    :class="plain ? 'items-center px-[4px]' : 'items-end px-[6px] pb-[6px]'"
    class="ctxa-press ctxa-reading-like h-[44px] min-w-[44px] flex justify-center"
    role="button"
    tabindex="0"
    :aria-label="accessibleLabel"
    :aria-pressed="liked"
    :aria-disabled="disabled ? 'true' : undefined"
    @tap.stop="onTap"
    @touchstart.stop="onTouchStart"
    @touchmove.stop="onTouchMove"
    @touchend.stop="onTouchEnd"
    @touchcancel.stop="onTouchCancel"
  >
    <!-- Plain (ADR 0042 source row): no pill. Phosphor line / fill pair, 22px and accent like the play
         icon beside it; the filled shape, not colour, tells that this learner liked it. -->
    <view
      v-if="plain"
      class="ctxa-press__icon flex items-center gap-[3px] text-[13px] text-ctxa-accent-strong font-700 leading-[1] tabular-nums"
      :class="{ 'opacity-55': disabled }"
      aria-hidden="true"
    >
      <view
        v-if="liked"
        key="liked"
        class="i-ph-thumbs-up-fill h-[22px] w-[22px] flex-none"
        :class="{ 'animate-bookmark-pop': popped }"
      />
      <view v-else key="unliked" class="i-ph-thumbs-up h-[22px] w-[22px] flex-none" />
      <text v-if="label">
        {{ label }}
      </text>
    </view>
    <view
      v-else
      class="ctxa-press__icon ctxa-reading-like__pill h-[28px] min-w-[28px] flex items-center justify-center gap-[3px] rounded-ctxa-round text-[12px] font-700 leading-[1] tabular-nums"
      :class="[
        liked ? 'ctxa-reading-like__pill--liked text-ctxa-accent-strong' : 'bg-ctxa-surface text-ctxa-ink-secondary',
        label ? 'px-[9px]' : 'px-0',
        { 'opacity-55': disabled },
      ]"
      aria-hidden="true"
    >
      <view
        v-if="liked"
        key="liked"
        class="i-ph-thumbs-up-fill h-[15px] w-[15px] flex-none"
        :class="{ 'animate-bookmark-pop': popped }"
      />
      <view v-else key="unliked" class="i-ph-thumbs-up h-[15px] w-[15px] flex-none" />
      <text v-if="label">
        {{ label }}
      </text>
    </view>
  </view>
</template>

<style scoped>
/* Opaque pill over scrolling text: a translucent accent tint needs the surface underneath. */
.ctxa-reading-like__pill {
  box-shadow: 0 0 0 1px var(--ctxa-line), var(--ctxa-shadow-selector);
}

.ctxa-reading-like__pill--liked {
  background: linear-gradient(var(--ctxa-highlight), var(--ctxa-highlight)), var(--ctxa-surface);
  box-shadow: 0 0 0 1px var(--ctxa-accent), var(--ctxa-shadow-selector);
}

/* #ifdef H5 */
.ctxa-reading-like:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: -2px;
}
/* #endif */
</style>
