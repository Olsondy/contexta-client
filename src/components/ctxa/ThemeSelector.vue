<script setup lang="ts">
import type { ThemePreference } from '@/stores/preferences'

const props = defineProps<{
  modelValue: ThemePreference
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ThemePreference]
}>()

const options = [
  { value: 'system', label: '跟随系统', icon: 'i-hugeicons-computer-phone-sync' },
  { value: 'light', label: '浅色主题', icon: 'i-hugeicons-sun-01' },
  { value: 'dark', label: '深色主题', icon: 'i-hugeicons-moon-02' },
] as const
const activeIndex = computed(() => Math.max(
  0,
  options.findIndex(option => option.value === props.modelValue),
))

function select(value: ThemePreference) {
  if (value !== props.modelValue)
    emit('update:modelValue', value)
}
</script>

<template>
  <view
    class="ctxa-theme-selector relative grid grid-cols-3 h-[44px] rounded-ctxa-sm bg-ctxa-surface-muted px-[2px]"
    role="radiogroup"
    aria-label="主题模式"
  >
    <view
      class="ctxa-theme-selector__indicator pointer-events-none absolute bottom-[2px] left-[2px] top-[2px] rounded-[10px] bg-ctxa-surface shadow-ctxa-selector"
      :style="{
        width: 'calc((100% - 4px) / 3)',
        transform: `translateX(${activeIndex * 100}%)`,
      }"
      aria-hidden="true"
    />
    <view
      v-for="option in options"
      :key="option.value"
      hover-class="none"
      class="ctxa-theme-selector__option relative z-1 h-[44px] w-[44px] flex items-center justify-center border-0 rounded-[5px] bg-transparent p-0 text-[17px]"
      :class="modelValue === option.value ? 'ctxa-theme-selector__option--active text-ctxa-accent-strong' : 'text-ctxa-ink-tertiary'"
      role="radio"
      :tabindex="modelValue === option.value ? 0 : -1"
      :aria-label="option.label"
      :aria-checked="modelValue === option.value ? 'true' : 'false'"
      @tap="select(option.value)"
    >
      <view class="ctxa-theme-selector__icon" :class="option.icon" aria-hidden="true" />
    </view>
  </view>
</template>

<style scoped>
.ctxa-theme-selector__option {
  cursor: pointer;
  appearance: none;
  -webkit-appearance: none;
  -webkit-tap-highlight-color: transparent;
  outline: none;
  transition:
    color 180ms ease,
    background-color 180ms ease,
    transform 180ms var(--ctxa-ease);
}

.ctxa-theme-selector__indicator {
  transition: transform 180ms var(--ctxa-ease);
}

.ctxa-theme-selector__option:active {
  transform: scale(0.94);
}

.ctxa-theme-selector__option:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}

.ctxa-theme-selector__icon {
  transition: transform 180ms var(--ctxa-ease);
}

.ctxa-theme-selector__option--active .ctxa-theme-selector__icon {
  transform: scale(1.08);
}

/* #ifdef H5 */
.ctxa-theme-selector__option:active,
.ctxa-theme-selector__option--active .ctxa-theme-selector__icon {
  transform: none;
}
/* #endif */
</style>
