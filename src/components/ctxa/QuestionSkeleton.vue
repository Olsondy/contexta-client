<script setup lang="ts">
// The waiting body under a loading CtxaPracticeHeader, in the rows a question will take. Shared by the
// practice page and an opened shared question, so both wait in the same shape.
defineProps<{ label: string }>()
</script>

<template>
  <view class="px-[20px]" role="status" aria-busy="true" :aria-label="label">
    <view class="h-[20px] flex items-center gap-ctxa-3">
      <view class="ctxa-question-skeleton__block h-[12px] w-[34%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
      <view class="h-[3px] flex-1 rounded-ctxa-round bg-ctxa-line-strong" />
    </view>
    <view class="mt-ctxa-2 min-h-[44px] flex items-center">
      <view class="ctxa-question-skeleton__block h-[12px] w-[38%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
    </view>
    <view class="ctxa-question-skeleton__block h-[150px] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
    <view class="ctxa-question-skeleton__block mt-ctxa-6 h-[38px] w-[86%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
    <view v-for="item in 4" :key="item" class="ctxa-question-skeleton__block mt-ctxa-2 h-[56px] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" />
  </view>
</template>

<style scoped>
.ctxa-question-skeleton__block {
  background-image: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  background-repeat: no-repeat;
  background-size: 180px 100%;
  animation: ctxa-question-skeleton 1.4s ease-in-out infinite;
}

@keyframes ctxa-question-skeleton {
  from { background-position: -180px 0; }
  to { background-position: calc(100% + 180px) 0; }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-question-skeleton__block {
    background-image: none;
    animation: none;
  }
}
</style>
