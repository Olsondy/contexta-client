<script setup lang="ts">
import type { BlankChoiceStatus } from '@/domain/session-presentation'

// One pick between two one-character words, printed inside the sentence like a test paper: （ 是 / 否 ）.
// After the pick the brackets close around that word and the other one leaves. Only transforms and opacity
// move, over a fixed 120px slot, so the distances below hold for one-character words only.
const props = withDefaults(defineProps<{
  before: string
  after: string
  options: { id: string, label: string }[]
  /** The word in the brackets, or null while both are offered. */
  value: string | null
  status: BlankChoiceStatus
  disabled?: boolean
  /** False when an earlier result is shown again, so its mark does not replay. */
  animateResult?: boolean
}>(), { animateResult: true })
const emit = defineEmits<{ choose: [id: string] }>()

// Bound, not literal: the compiler pads literal text with spaces, and a padded bracket could wrap.
const MARKS = { open: '（', close: '）', slash: '/' } as const
const RESULTS = {
  correct: { note: '答对了', ink: 'text-ctxa-positive', icon: 'i-hugeicons-tick-01', motion: 'animate-settle-in' },
  incorrect: { note: '答错了', ink: 'text-ctxa-negative', icon: 'i-hugeicons-multiplication-sign', motion: 'animate-head-shake' },
} as const
const result = computed(() => props.status === 'correct' || props.status === 'incorrect' ? RESULTS[props.status] : null)
const note = computed(() => result.value?.note ?? (props.status === 'revealed' ? '正确答案' : ''))

function optionClass(id: string, index: number) {
  const chosen = props.value === id
  return [
    index === 0 ? 'blank-choice__option--first left-0' : 'blank-choice__option--second right-0',
    chosen && result.value ? result.value.ink : 'text-ctxa-ink',
    { 'blank-choice__option--chosen': chosen, 'blank-choice__option--gone': props.value !== null && !chosen },
  ]
}

function choose(id: string) {
  if (!props.disabled && props.value === null)
    emit('choose', id)
}
</script>

<template>
  <view
    class="blank-choice w-full flex justify-center pb-[28px] text-[18px] text-ctxa-ink leading-[48px]"
    :class="{ 'blank-choice--closed': value !== null, 'blank-choice--judged': result }"
    role="radiogroup"
    :aria-label="`${before}${options.map(option => option.label).join('')}${after}`"
  >
    <view class="blank-choice__before flex-none whitespace-nowrap" aria-hidden="true">
      {{ before }}
    </view>
    <view class="relative h-[48px] w-[120px] flex-none">
      <view class="blank-choice__open pointer-events-none absolute left-0 top-0 w-[18px] whitespace-nowrap" aria-hidden="true">
        {{ MARKS.open }}
      </view>
      <view class="blank-choice__close pointer-events-none absolute right-0 top-0 w-[18px] whitespace-nowrap" aria-hidden="true">
        {{ MARKS.close }}
      </view>
      <view class="blank-choice__slash pointer-events-none absolute left-0 right-0 top-0 text-center text-ctxa-ink-tertiary" aria-hidden="true">
        {{ MARKS.slash }}
      </view>
      <view
        v-for="(option, index) in options"
        :key="option.id"
        class="blank-choice__option absolute top-0 h-[48px] w-[60px] text-center font-700"
        :class="optionClass(option.id, index)"
        role="radio"
        :tabindex="disabled || value !== null ? -1 : 0"
        :aria-checked="value === option.id && status !== 'revealed'"
        :aria-disabled="disabled || value !== null"
        :aria-hidden="value !== null && value !== option.id"
        :aria-label="value === option.id && note ? `${option.label}，${note}` : option.label"
        @tap="choose(option.id)"
      >
        <text class="relative">
          {{ option.label }}
        </text>
      </view>
      <view v-if="result" class="pointer-events-none absolute left-[60px] top-0 h-[48px] w-[22px] flex items-center justify-center text-[20px]" :class="result.ink" aria-hidden="true">
        <view :class="[result.icon, animateResult ? result.motion : '']" />
      </view>
      <view v-if="note" class="pointer-events-none absolute left-0 right-0 top-[50px] text-center text-[14px] leading-[20px]" :class="result ? result.ink : 'text-ctxa-ink-secondary'" aria-hidden="true">
        {{ note }}
      </view>
    </view>
    <view class="blank-choice__after flex-none whitespace-nowrap" aria-hidden="true">
      {{ after }}
    </view>
  </view>
</template>

<style scoped>
.blank-choice__before,
.blank-choice__after,
.blank-choice__open,
.blank-choice__close {
  transition: transform 260ms var(--ctxa-ease);
}

.blank-choice__slash {
  transition: opacity 120ms ease;
}

.blank-choice__option {
  transition: transform 260ms var(--ctxa-ease), opacity 140ms ease, color 180ms ease;
}

.blank-choice__option::before {
  position: absolute;
  top: 6px;
  right: 8px;
  bottom: 6px;
  left: 8px;
  border-radius: 10px;
  background: var(--ctxa-surface-strong);
  content: '';
  opacity: 0;
  transition: opacity 120ms ease;
}

.blank-choice:not(.blank-choice--closed) .blank-choice__option:active::before {
  opacity: 1;
}

.blank-choice__option--first {
  transform: translateX(5px);
}

.blank-choice__option--second {
  transform: translateX(-5px);
}

.blank-choice__option--gone {
  opacity: 0;
}

.blank-choice--closed .blank-choice__slash {
  opacity: 0;
}

.blank-choice--closed .blank-choice__before,
.blank-choice--closed .blank-choice__open {
  transform: translateX(14px);
}

.blank-choice--closed .blank-choice__after,
.blank-choice--closed .blank-choice__close {
  transform: translateX(-14px);
}

.blank-choice__option--first.blank-choice__option--chosen {
  transform: translateX(30px);
}

.blank-choice__option--second.blank-choice__option--chosen {
  transform: translateX(-30px);
}

/* The word makes room for its mark. */
.blank-choice--judged .blank-choice__option--first.blank-choice__option--chosen {
  transform: translateX(20px);
}

.blank-choice--judged .blank-choice__option--second.blank-choice__option--chosen {
  transform: translateX(-40px);
}

/* #ifdef H5 */
.blank-choice__option:focus-visible {
  outline: 2px solid var(--ctxa-focus);
  outline-offset: -4px;
}
/* #endif */

@media (prefers-reduced-motion: reduce) {
  .blank-choice__before,
  .blank-choice__after,
  .blank-choice__open,
  .blank-choice__close,
  .blank-choice__option {
    transition: none;
  }
}
</style>
