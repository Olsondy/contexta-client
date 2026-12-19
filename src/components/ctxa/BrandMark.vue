<script setup lang="ts">
import { usePreferenceStore } from '@/stores/preferences'

const preferences = usePreferenceStore()
const markSource = computed(() => (
  preferences.resolvedTheme.value === 'light'
    ? '/static/contexta-mark-context-lens-ink.svg'
    : '/static/contexta-mark-context-lens.svg'
))
</script>

<template>
  <view class="h-11 w-11 flex items-center justify-start" role="img" aria-label="Contexta 语境透镜品牌标志">
    <image
      class="h-10 w-10"
      :src="markSource"
      mode="aspectFit"
      aria-hidden="true"
    />
  </view>
</template>
