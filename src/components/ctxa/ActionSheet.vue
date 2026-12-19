<script setup lang="ts">
interface ActionSheetOption {
  value: string
  label: string
  description?: string
}

withDefaults(defineProps<{
  open: boolean
  title: string
  description?: string
  options: readonly ActionSheetOption[]
  selectedValue?: string
}>(), {
  description: undefined,
  selectedValue: undefined,
})

const emit = defineEmits<{
  close: []
  select: [value: string]
}>()

function select(value: string) {
  emit('select', value)
}
</script>

<template>
  <CtxaBottomSheet :open="open" :title="title" @close="emit('close')">
    <text v-if="description" class="mb-ctxa-4 block text-[16px] text-ctxa-ink-secondary leading-[1.55]">
      {{ description }}
    </text>

    <view class="mb-ctxa-2 flex flex-col overflow-hidden rounded-ctxa-md bg-ctxa-surface-muted">
      <view
        v-for="option in options"
        :key="option.value"
        class="ctxa-action-sheet__option h-[56px] w-full flex items-center gap-ctxa-3 border-0 border-b border-ctxa-line rounded-none border-solid bg-transparent px-ctxa-4 py-ctxa-3 text-left"
        role="button"
        tabindex="0"
        :aria-label="`选择${option.label}`"
        :aria-pressed="option.value === selectedValue"
        hover-class="ctxa-action-sheet__option--pressed"
        @tap="select(option.value)"
      >
        <view
          class="h-[24px] w-[24px] flex flex-none items-center justify-center rounded-ctxa-round text-[16px]"
          :class="option.value === selectedValue ? 'border border-ctxa-accent border-solid text-ctxa-accent-strong' : 'border border-ctxa-line-strong border-solid text-transparent'"
          aria-hidden="true"
        >
          <view v-if="option.value === selectedValue" class="i-hugeicons-tick-02" />
        </view>
        <view class="min-w-0 flex flex-1 flex-col gap-ctxa-1">
          <text class="text-[16px] text-ctxa-ink font-700 leading-[1.45]">
            {{ option.label }}
          </text>
          <text v-if="option.description" class="text-[14px] text-ctxa-ink-secondary leading-[1.45]">
            {{ option.description }}
          </text>
        </view>
      </view>
    </view>
  </CtxaBottomSheet>
</template>

<style scoped>
.ctxa-action-sheet__option:last-child {
  border-bottom: 0;
}

.ctxa-action-sheet__option {
  box-sizing: border-box;
  margin: 0;
  border-radius: 0;
  line-height: normal;
}

.ctxa-action-sheet__option--pressed {
  background: var(--ctxa-surface-strong);
}

.ctxa-action-sheet__option:focus-visible {
  position: relative;
  z-index: 1;
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
</style>
