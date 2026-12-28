<script setup lang="ts">
// The waiting body under a loading CtxaPracticeHeader, in the rows a question will take. Shared by the
// practice page and an opened shared question, so both wait in the same shape.
defineProps<{
  label: string
  /** The practice page has a progress row above the question; a shared question does not. */
  progress?: boolean
}>()

const PASSAGE_WIDTHS = ['100%', '94%', '98%', '90%', '56%']
const CHOICE_WIDTHS = ['52%', '64%', '44%', '58%']
</script>

<template>
  <view class="px-[20px]" role="status" aria-busy="true" :aria-label="label">
    <!-- The track shares the colour of the other bars: nothing has been answered, so it must not stand out. -->
    <view v-if="progress" class="h-[20px] flex items-center gap-ctxa-3">
      <view class="h-[12px] w-[34%] rounded-[6px] bg-ctxa-surface-strong" />
      <view class="h-[3px] flex-1 rounded-ctxa-round bg-ctxa-surface-strong" />
    </view>
    <view class="mt-ctxa-2 border-b border-ctxa-line border-b-solid pb-ctxa-6">
      <view class="min-h-[44px] flex items-center">
        <view class="h-[12px] w-[38%] rounded-[6px] bg-ctxa-surface-strong" />
      </view>
      <!-- Lines on the 27.5px pitch of the passage text. -->
      <view v-for="width in PASSAGE_WIDTHS" :key="width" class="h-[27.5px] flex items-center">
        <view class="ctxa-question-skeleton__line h-[14px] rounded-[6px] bg-ctxa-surface-strong" :style="{ width }" />
      </view>
    </view>
    <view class="mt-[23px] h-[24px] flex items-center">
      <view class="ctxa-question-skeleton__line h-[16px] w-[78%] rounded-[6px] bg-ctxa-surface-strong" />
    </view>
    <view class="mt-[17px] flex flex-col gap-ctxa-2">
      <view v-for="width in CHOICE_WIDTHS" :key="width" class="box-border h-[60px] flex items-center border border-ctxa-line rounded-ctxa-sm border-solid bg-ctxa-surface px-[12px]">
        <view class="mr-[18px] h-[14px] w-[14px] flex-none rounded-[5px] bg-ctxa-surface-strong" />
        <view class="h-[14px] rounded-[6px] bg-ctxa-surface-strong" :style="{ width }" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.ctxa-question-skeleton__line {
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
  .ctxa-question-skeleton__line {
    background-image: none;
    animation: none;
  }
}
</style>
