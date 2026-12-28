<script setup lang="ts">
import { playHaptic } from '@/services/haptics'

// The check that settles once when a purchase or redemption succeeds. The sheet title says the result;
// this mark is decorative.
const props = defineProps<{ active: boolean }>()

// Matches the bottom sheet entrance, so the check lands on a resting sheet.
const SETTLE_DELAY_MS = 320
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => props.active, (active) => {
  clearTimeout(timer)
  if (active)
    timer = setTimeout(playHaptic, SETTLE_DELAY_MS, 'milestone')
}, { immediate: true })
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <view class="ctxa-success-mark mx-auto h-[64px] w-[64px] flex items-center justify-center rounded-full bg-ctxa-action text-[34px] text-ctxa-on-action" aria-hidden="true">
    <view class="i-hugeicons-tick-01" />
  </view>
</template>

<style scoped>
.ctxa-success-mark {
  animation: ctxa-success-mark 180ms 320ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

@keyframes ctxa-success-mark {
  from { opacity: 0; transform: scale(0.84); }
  to { opacity: 1; transform: scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-success-mark { animation: none; }
}
</style>
