<script setup lang="ts">
import { learningPriorityLevels, learningPriorityMeta, learningPrioritySheetSubtitle, learningPrioritySheetTitle } from '@/domain/learning-priority'

// What the three learning-priority levels mean; opened from an opened word on the home and saved pages.
defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <CtxaBottomSheet
    :open="open"
    :title="learningPrioritySheetTitle"
    :subtitle="learningPrioritySheetSubtitle"
    @close="emit('close')"
  >
    <view class="mb-ctxa-2 mt-ctxa-1">
      <view
        v-for="level in learningPriorityLevels"
        :key="level"
        class="min-h-[44px] flex items-center gap-ctxa-3"
      >
        <view
          class="priority-meter w-[42px] flex flex-none items-center gap-[3px]"
          :class="`priority-meter--${level}`"
          aria-hidden="true"
        >
          <view
            v-for="segment in 3"
            :key="`${level}-${segment}`"
            class="priority-meter__segment h-[4px] w-[12px] rounded-ctxa-round bg-ctxa-line-strong"
            :class="{ 'priority-meter__segment--active': segment <= learningPriorityMeta[level].activeSegments }"
            :style="{ '--priority-segment': segment }"
          />
        </view>
        <text class="text-[15px] text-ctxa-ink font-700">
          {{ learningPriorityMeta[level].label }}
        </text>
        <text class="ml-auto text-right text-[13px] text-ctxa-ink-secondary">
          {{ learningPriorityMeta[level].description }}
        </text>
      </view>
    </view>
  </CtxaBottomSheet>
</template>

<style scoped>
.priority-meter__segment--active {
  transform-origin: left center;
  animation: priority-segment-enter 420ms var(--ctxa-ease) both;
  animation-delay: calc((var(--priority-segment) - 1) * 70ms);
}

.priority-meter--low .priority-meter__segment--active {
  background: var(--ctxa-ink-tertiary);
}

.priority-meter--medium .priority-meter__segment--active {
  background: var(--ctxa-accent);
}

.priority-meter--high .priority-meter__segment--active {
  background: var(--ctxa-accent-strong);
}

@keyframes priority-segment-enter {
  from {
    opacity: 0.28;
    transform: scaleX(0.2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .priority-meter__segment--active {
    animation: none;
  }
}
</style>
