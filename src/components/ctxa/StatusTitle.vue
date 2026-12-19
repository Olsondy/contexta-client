<script setup lang="ts">
// One-line status title for secondary pages (ADR 0025): a small caramel dot, the page name and an
// optional count or state on the right, as on the wordbook page. It only says where the learner is;
// the page's own content stays the focus, so there is no display heading or decorative subtitle.

defineProps<{
  title: string
}>()

defineSlots<{
  /** Right side: a count or state, e.g. “已拥有 1 / 6”. */
  aside?: () => unknown
}>()
</script>

<template>
  <view class="min-h-[44px] flex items-center justify-between gap-ctxa-5 px-ctxa-1 pt-ctxa-2">
    <view class="min-w-0 flex items-center gap-ctxa-3" role="heading" aria-level="1">
      <view class="h-[7px] w-[7px] flex-none rounded-ctxa-round bg-ctxa-accent" aria-hidden="true" />
      <text class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[19px] text-ctxa-ink font-700 leading-[1.35] tracking-[-0.02em]">
        {{ title }}
      </text>
    </view>
    <slot name="aside" />
  </view>
</template>
