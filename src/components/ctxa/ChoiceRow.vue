<script setup lang="ts">
const props = withDefaults(defineProps<{
  label: string
  hint?: string
  hintVisible?: boolean
  marker?: string
  selected?: boolean
  correct?: boolean
  incorrect?: boolean
  disabled?: boolean
  /** False when an earlier result is shown again, so its mark does not replay. */
  animateResult?: boolean
}>(), {
  hint: undefined,
  hintVisible: false,
  marker: undefined,
  selected: false,
  correct: false,
  incorrect: false,
  disabled: false,
  animateResult: true,
})

const emit = defineEmits<{
  click: []
}>()

// Full class names, so UnoCSS can find them in the source.
const STATE_CLASSES = {
  negative: { border: 'border-ctxa-negative', ink: 'text-ctxa-negative' },
  positive: { border: 'border-ctxa-positive', ink: 'text-ctxa-positive' },
  accent: { border: 'border-ctxa-accent', ink: 'text-ctxa-accent' },
} as const

// The answer state outranks selection: incorrect, then correct, then selected.
const stateColor = computed(() => props.incorrect
  ? 'negative'
  : props.correct
    ? 'positive'
    : props.selected ? 'accent' : null)
const rowClass = computed(() => [
  stateColor.value ? STATE_CLASSES[stateColor.value].border : 'border-ctxa-line',
  props.disabled ? 'choice--disabled cursor-default' : 'cursor-pointer',
])

const renderedHint = ref(props.hintVisible)
const hintLeaving = ref(false)
let hideHintTimer: ReturnType<typeof setTimeout> | undefined

watch(() => props.hintVisible, (visible) => {
  if (hideHintTimer)
    clearTimeout(hideHintTimer)

  if (visible) {
    renderedHint.value = true
    hintLeaving.value = false
    return
  }

  if (!renderedHint.value)
    return

  hintLeaving.value = true
  hideHintTimer = setTimeout(() => {
    renderedHint.value = false
    hintLeaving.value = false
    hideHintTimer = undefined
  }, 160)
})

onBeforeUnmount(() => {
  if (hideHintTimer)
    clearTimeout(hideHintTimer)
})

function handleTap() {
  if (!props.disabled)
    emit('click')
}
</script>

<template>
  <view
    class="choice m-0 box-border min-h-[56px] w-full flex items-center border rounded-ctxa-sm border-solid bg-ctxa-surface px-[12px] py-[15px] text-left text-ctxa-ink"
    :class="rowClass"
    role="button"
    :tabindex="disabled ? -1 : 0"
    :aria-disabled="disabled ? 'true' : undefined"
    :aria-pressed="selected"
    @tap="handleTap"
  >
    <text v-if="marker" class="choice__marker mr-[10px] h-[28px] w-[28px] inline-flex flex-none items-center justify-center rounded-ctxa-xs bg-transparent text-[13px] text-ctxa-ink-secondary font-700">
      {{ marker }}
    </text>
    <view class="choice__copy min-w-0 flex flex-1 flex-col items-stretch">
      <text class="choice__label block text-[16px] font-400 leading-[1.5]">
        {{ label }}
      </text>
      <text
        v-if="hint && renderedHint"
        class="choice__hint block min-w-0 text-[16px] text-ctxa-ink-secondary leading-[1.5]"
        :class="{
          'choice__hint--entering': hintVisible && !hintLeaving,
          'choice__hint--leaving': hintLeaving,
        }"
        :aria-hidden="hintLeaving ? 'true' : undefined"
      >
        {{ hint }}
      </text>
    </view>
    <view class="choice__state ml-[10px] h-[22px] w-[22px] flex flex-none items-center justify-center text-[19px]" :class="STATE_CLASSES[stateColor ?? 'accent'].ink" aria-hidden="true">
      <view v-if="correct" class="i-hugeicons-tick-01" :class="{ 'choice__state-enter': animateResult }" />
      <view v-else-if="incorrect" class="i-hugeicons-multiplication-sign" :class="{ 'animate-head-shake': animateResult }" />
      <view v-else-if="selected" class="choice__dot h-[9px] w-[9px] rounded-full bg-ctxa-accent" />
    </view>
  </view>
</template>

<style scoped>
.choice {
  transition: transform 180ms var(--ctxa-ease), border-color 180ms ease;
}

.choice:active:not(.choice--disabled) {
  transform: scale(0.985);
}

/* #ifdef H5 */
.choice:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 2px;
}
/* #endif */

.choice__label {
  overflow-wrap: anywhere;
}

.choice__hint {
  overflow-wrap: anywhere;
  transition:
    opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}

.choice__hint--leaving {
  opacity: 0;
  transform: translateY(-3px);
}

.choice__hint--entering {
  animation: ctxa-page-slide-enter var(--ctxa-motion-page-arrival-duration) var(--ctxa-motion-page-arrival-ease) both;
}

.choice__state-enter {
  animation: choice-state-enter 160ms cubic-bezier(0.25, 1, 0.5, 1) both;
}

@keyframes choice-state-enter {
  from {
    opacity: 0;
    transform: scale(0.88);
  }

  to {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .choice__hint {
    transition: none;
  }

  .choice__hint--entering,
  .choice__state-enter {
    animation: none;
  }
}
</style>
