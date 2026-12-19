<script setup lang="ts">
const props = withDefaults(defineProps<{
  open: boolean
  title: string
  description: string
  confirmText: string
  cancelText?: string
}>(), {
  cancelText: '取消',
})

const emit = defineEmits<{
  close: []
  confirm: []
}>()

function snapshot() {
  return {
    title: props.title,
    description: props.description,
    confirmText: props.confirmText,
    cancelText: props.cancelText,
  }
}

// Pages clear their copy as they close; keep the last open copy through the exit animation.
const shown = ref(snapshot())
watch(() => props.open ? snapshot() : null, (next) => {
  if (next)
    shown.value = next
}, { flush: 'sync' })
</script>

<template>
  <CtxaDialog :open="open" :title="shown.title" dialog-role="alertdialog" @close="emit('close')">
    <!-- 36px and the right padding keep the heading clear of the shell's close control. -->
    <text class="block min-h-[36px] pr-[48px] text-[23px] text-ctxa-ink font-700 leading-[1.3] tracking-[-0.03em]">
      {{ shown.title }}
    </text>
    <text class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
      {{ shown.description }}
    </text>
    <view class="grid grid-cols-2 mt-ctxa-6 gap-ctxa-3">
      <CtxaButton variant="secondary" @click="emit('close')">
        {{ shown.cancelText }}
      </CtxaButton>
      <CtxaButton @click="emit('confirm')">
        {{ shown.confirmText }}
      </CtxaButton>
    </view>
  </CtxaDialog>
</template>
