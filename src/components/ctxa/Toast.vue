<script setup lang="ts">
import type { ToastMessage } from '@/services/toast'
import { toastMessage } from '@/services/toast'

// Matches the CSS exit animation.
const EXIT_MS = 160

const shown = ref<ToastMessage | null>(null)
const leaving = ref(false)
let exitTimer: ReturnType<typeof setTimeout> | undefined

// A replaced or dismissed message leaves first; the latest one then enters on a fresh node.
watch(toastMessage, (next) => {
  if (exitTimer !== undefined)
    clearTimeout(exitTimer)
  exitTimer = undefined
  if (!shown.value) {
    leaving.value = false
    shown.value = next
    return
  }
  leaving.value = true
  exitTimer = setTimeout(async () => {
    exitTimer = undefined
    shown.value = null
    leaving.value = false
    await nextTick()
    shown.value = toastMessage.value
  }, EXIT_MS)
}, { immediate: true })

onUnmounted(() => {
  if (exitTimer !== undefined)
    clearTimeout(exitTimer)
})
</script>

<template>
  <!-- Above sheets (50) and dialogs (60); never intercepts touches. The top variant sits just under the brand bar, whose measured height the shell publishes. -->
  <view
    v-if="shown"
    class="pointer-events-none fixed left-0 right-0 z-[70] flex justify-center px-ctxa-6"
    :class="shown.position === 'center' ? 'ctxa-toast-layer--center top-[50%]' : 'top-[calc(var(--ctxa-app-header-space)_+_4px)]'"
    role="status"
    aria-live="polite"
  >
    <view
      class="ctxa-toast max-w-[330px] flex items-start gap-[10px] border rounded-ctxa-md border-solid bg-ctxa-toast-surface px-ctxa-4 py-[10px] shadow-ctxa-toast"
      :class="[
        shown.tone === 'success'
          ? 'text-ctxa-toast-positive'
          : shown.tone === 'error'
            ? 'text-ctxa-toast-negative'
            : 'text-ctxa-toast-ink',
        // Every toast keeps a neutral hairline edge; an outlined result toast tints it with its tone.
        shown.outlined && shown.tone === 'success'
          ? 'border-ctxa-toast-positive-line'
          : shown.outlined && shown.tone === 'error'
            ? 'border-ctxa-toast-negative-line'
            : 'border-ctxa-toast-line',
        { 'ctxa-toast--leaving': leaving },
      ]"
    >
      <view
        v-if="shown.tone !== 'plain'"
        class="mt-[1px] h-[20px] w-[20px] flex-none text-[20px]"
        :class="shown.tone === 'success' ? 'i-hugeicons-checkmark-circle-02' : 'i-hugeicons-alert-circle'"
        aria-hidden="true"
      />
      <view class="min-w-0 flex flex-col">
        <text class="text-[15px] font-700 leading-[1.45]">
          {{ shown.text }}
        </text>
        <text v-if="shown.detail" class="mt-[1px] text-[13px] text-ctxa-toast-ink font-400 leading-[1.45]">
          {{ shown.detail }}
        </text>
      </view>
    </view>
  </view>
</template>

<style scoped>
/* Centre variant: top-[50%] sits in the template; the full transform stays here (no UnoCSS translate in the mini program). */
.ctxa-toast-layer--center {
  transform: translateY(-50%);
}

.ctxa-toast {
  animation: ctxa-toast-enter 240ms var(--ctxa-ease) both;
}

.ctxa-toast--leaving {
  animation: ctxa-toast-exit 160ms cubic-bezier(0.4, 0, 1, 1) both;
}

@keyframes ctxa-toast-enter {
  from {
    opacity: 0;
    transform: translate3d(0, -14px, 0);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes ctxa-toast-exit {
  from {
    opacity: 1;
    transform: none;
  }

  to {
    opacity: 0;
    transform: translate3d(0, -14px, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-toast,
  .ctxa-toast--leaving {
    animation: none;
  }
}
</style>
