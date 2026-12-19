<script setup lang="ts">
import { useImageResource } from '@/composables/useImageResource'

// The fixed parent owns geometry; a native wrapper must not interrupt percentage sizing.
defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' } })

const props = withDefaults(defineProps<{
  src?: string | null
  fallback?: string | null
  mode?: 'aspectFill' | 'aspectFit'
  lazyLoad?: boolean
  retryable?: boolean
  shimmer?: boolean
}>(), { src: null, fallback: null, mode: 'aspectFill', lazyLoad: false, retryable: true, shimmer: false })
const resource = useImageResource(() => props.src, () => props.fallback)
</script>

<template>
  <view class="relative h-full w-full flex items-center justify-center overflow-hidden" :aria-busy="resource.loading.value ? 'true' : undefined">
    <view v-if="!resource.ready.value" class="absolute bottom-0 left-0 right-0 top-0 flex flex-col items-center justify-center bg-ctxa-surface-muted">
      <view v-if="shimmer && resource.loading.value" class="ctxa-resource-image__shimmer absolute bottom-0 left-0 right-0 top-0" aria-hidden="true" />
      <template v-if="!resource.loading.value">
        <slot name="fallback">
          <view class="i-hugeicons-catalogue h-[22px] w-[22px] text-ctxa-ink-tertiary" aria-hidden="true" />
        </slot>
        <view v-if="src && retryable" class="min-h-[44px] min-w-[44px] flex items-center justify-center text-[12px] text-ctxa-accent-strong" role="button" tabindex="0" aria-label="重新加载图片" @tap.stop="resource.retry()">
          重试
        </view>
      </template>
    </view>
    <image
      v-for="image in resource.images.value"
      :key="image.key"
      class="ctxa-resource-image absolute left-0 top-0 h-full w-full"
      :src="image.src"
      :mode="mode"
      :lazy-load="lazyLoad"
      :style="{ opacity: resource.ready.value ? 1 : 0 }"
      aria-hidden="true"
      @load="resource.loaded(image)"
      @error="resource.failed(image)"
    />
  </view>
</template>

<style scoped>
.ctxa-resource-image__shimmer {
  background: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  transform: translateX(-100%);
  animation: ctxa-resource-image-shimmer 1.35s ease-in-out infinite;
}

@keyframes ctxa-resource-image-shimmer {
  to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-resource-image__shimmer {
    animation: none;
  }
}
</style>
