<script setup lang="ts">
const props = withDefaults(defineProps<{
  src?: string | null
  size?: number
  lazyLoad?: boolean
  earned: boolean
  retryable?: boolean
}>(), { src: null, size: 140, lazyLoad: false, retryable: false })
</script>

<template>
  <view
    class="flex flex-none items-center justify-center"
    :style="{ width: `${size}px`, height: `${size}px` }"
    :aria-hidden="retryable ? undefined : 'true'"
  >
    <CtxaResourceImage :src="props.src" :lazy-load="lazyLoad" :retryable="retryable" mode="aspectFit">
      <template #fallback>
        <view class="i-hugeicons-award-01 h-[36px] w-[36px]" :class="earned ? 'text-ctxa-accent-strong' : 'text-ctxa-ink-tertiary'" aria-hidden="true" />
      </template>
    </CtxaResourceImage>
  </view>
</template>
