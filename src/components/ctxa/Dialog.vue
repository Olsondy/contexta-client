<script setup lang="ts">
import { useBadgeCelebrationBlocker } from '@/composables/useBadgeCelebrations'
import { useNativeTabBarOverlay } from '@/composables/useNativeTabBar'
import { usePreferenceStore } from '@/stores/preferences'

const props = withDefaults(defineProps<{
  open: boolean
  /** Accessible name of the dialog; the visible heading belongs to the slot. */
  title: string
  animated?: boolean
  entrance?: 'default' | 'completion'
  /** Remeasure an overlay when optional slot content changes the panel height. */
  layoutKey?: string
  dialogRole?: 'dialog' | 'alertdialog'
  closeLabel?: string
  /** Visible heading at the top left; content dialogs share this heading and its optional subheading. */
  heading?: string
  subheading?: string
  /** Drops the panel padding so content such as a cover image reaches the panel edges. */
  flush?: boolean
  /** `on-image` puts the close mark on a dark disc so it reads on any picture. */
  closeTone?: 'default' | 'on-image'
  blockBadgeCelebrations?: boolean
  /** False keeps the dialog open until the content itself resolves it: no close mark, scrim or Escape. */
  dismissible?: boolean
  /** `bottom` rests the panel above the bottom safe area, leaving the upper screen to what is behind. */
  placement?: 'center' | 'bottom'
  /** False leaves what is behind undimmed; the layer still takes every touch. */
  scrim?: boolean
}>(), {
  animated: true,
  entrance: 'default',
  layoutKey: '',
  dialogRole: 'dialog',
  closeLabel: '关闭',
  heading: '',
  subheading: '',
  flush: false,
  closeTone: 'default',
  blockBadgeCelebrations: true,
  dismissible: true,
  placement: 'center',
  scrim: true,
})

const emit = defineEmits<{
  close: []
}>()
const instance = getCurrentInstance()
const slots = useSlots()
const overlayHeight = ref(0)
let overlayMeasurement = 0
watch(() => [props.open, props.layoutKey] as const, async ([open]) => {
  const measurement = ++overlayMeasurement
  if (!open)
    overlayHeight.value = 0
  if (!open || !slots.overlay)
    return
  await nextTick()
  uni.createSelectorQuery().in(instance?.proxy).select('.ctxa-dialog-panel').fields({ size: true }, (result) => {
    const size = result as { height?: number } | null
    if (props.open && measurement === overlayMeasurement && size?.height)
      overlayHeight.value = (uni.getWindowInfo().windowHeight + size.height) / 2
  }).exec()
}, { immediate: true })

// Matches the CSS exit animation.
const EXIT_MS = 180

// The layer outlives `open` by one exit animation.
const rendered = ref(props.open)
const closing = computed(() => rendered.value && !props.open)
let exitTimer: ReturnType<typeof setTimeout> | undefined
let prefersReducedMotion = () => false
// #ifdef H5
prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif

function cancelExit() {
  if (exitTimer !== undefined)
    clearTimeout(exitTimer)
  exitTimer = undefined
}

watch(() => props.open, (open) => {
  cancelExit()
  if (open) {
    rendered.value = true
    return
  }
  if (!rendered.value)
    return
  if (prefersReducedMotion()) {
    rendered.value = false
    return
  }
  exitTimer = setTimeout(() => {
    exitTimer = undefined
    rendered.value = false
  }, EXIT_MS)
}, { flush: 'sync' })

useNativeTabBarOverlay(() => rendered.value)
useBadgeCelebrationBlocker(() => rendered.value && props.blockBadgeCelebrations)
const preferences = usePreferenceStore()
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)

type FocusableTemplateRef = HTMLElement | { $el?: unknown }

const dialogPanel = ref<FocusableTemplateRef | null>(null)
const closeButton = ref<FocusableTemplateRef | null>(null)
let previousFocus: HTMLElement | null = null
let bodyAlreadyLocked = false
let isListeningForKeydown = false

function templateElement(target: FocusableTemplateRef | null) {
  const element = target instanceof HTMLElement ? target : target?.$el
  return element instanceof HTMLElement ? element : null
}

function focusTemplateRef(target: FocusableTemplateRef | null) {
  templateElement(target)?.focus()
}

function close() {
  if (props.open && props.dismissible)
    emit('close')
}

function handleDialogKeydown(event: KeyboardEvent) {
  // #ifdef H5
  if (event.key === 'Escape') {
    close()
    return
  }

  if (event.key !== 'Tab')
    return

  const panel = templateElement(dialogPanel.value)
  if (!panel)
    return

  const focusable = [...panel.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter(element => element.getAttribute('aria-hidden') !== 'true')
  const first = focusable[0]
  const last = focusable.at(-1)
  if (!first || !last)
    return

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  }
  else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
  // #endif
}

function startListeningForKeydown() {
  // #ifdef H5
  if (!isListeningForKeydown) {
    window.addEventListener('keydown', handleDialogKeydown)
    isListeningForKeydown = true
  }
  // #endif
}

function stopListeningForKeydown() {
  // #ifdef H5
  if (isListeningForKeydown) {
    window.removeEventListener('keydown', handleDialogKeydown)
    isListeningForKeydown = false
  }
  // #endif
}

watch(() => props.open, async (open) => {
  // #ifdef H5
  if (open) {
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    bodyAlreadyLocked = document.body.classList.contains('ctxa-dialog-open')
    document.body.classList.add('ctxa-dialog-open')
    startListeningForKeydown()
    await nextTick()
    focusTemplateRef(closeButton.value)
    return
  }

  stopListeningForKeydown()
  if (!bodyAlreadyLocked)
    document.body.classList.remove('ctxa-dialog-open')
  previousFocus?.focus()
  previousFocus = null
  // #endif
})

onUnmounted(() => {
  cancelExit()
  // #ifdef H5
  stopListeningForKeydown()
  if (!bodyAlreadyLocked)
    document.body.classList.remove('ctxa-dialog-open')
  // #endif
})
</script>

<template>
  <view
    v-if="rendered"
    class="ctxa-dialog-layer fixed inset-0 z-[60] flex justify-center px-ctxa-4"
    :class="[themeClass, placement === 'bottom' ? 'items-end pb-[calc(var(--ctxa-space-4)+env(safe-area-inset-bottom))]' : 'items-center', { 'ctxa-dialog-layer--animated': animated && !closing, 'ctxa-dialog-layer--completion': entrance === 'completion', 'ctxa-dialog-layer--closing': closing }]"
    :role="dialogRole"
    aria-modal="true"
    :aria-label="title"
  >
    <view
      class="ctxa-dialog-scrim absolute bottom-0 left-0 right-0 top-0"
      :class="{ 'bg-ctxa-scrim': scrim }"
      :style="entrance === 'completion' || !scrim ? undefined : '-webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px);'"
      aria-hidden="true"
      @tap="close"
      @touchmove.stop.prevent
    />
    <view
      ref="dialogPanel"
      class="ctxa-dialog-panel relative z-1 w-full overflow-hidden rounded-ctxa-xl bg-ctxa-surface shadow-ctxa-sheet"
      :class="[flush ? '' : 'p-ctxa-5', entrance === 'completion' ? 'max-w-[408px]' : 'max-w-[400px]']"
    >
      <view
        v-if="dismissible"
        ref="closeButton"
        class="ctxa-dialog-panel__close absolute right-ctxa-2 z-3 h-[44px] w-[44px] flex items-center justify-center"
        :class="closeTone === 'on-image' ? 'top-ctxa-2 text-[17px] text-white' : entrance === 'completion' ? 'top-ctxa-2 text-[19px] text-ctxa-ink' : 'top-ctxa-3 text-[19px] text-ctxa-ink-secondary'"
        role="button"
        tabindex="0"
        :aria-label="closeLabel"
        @tap="close"
      >
        <view v-if="closeTone === 'on-image'" class="ctxa-dialog-panel__disc absolute h-[32px] w-[32px] rounded-ctxa-round" aria-hidden="true" />
        <view class="i-hugeicons-cancel-01 relative" aria-hidden="true" />
      </view>
      <!-- `title` already names the dialog for assistive technology. -->
      <view v-if="heading" class="mb-ctxa-4 flex flex-col gap-ctxa-1 pr-[48px]" aria-hidden="true">
        <text class="text-[23px] text-ctxa-ink font-700 leading-[1.35]">
          {{ heading }}
        </text>
        <slot name="subheading">
          <text v-if="subheading" class="text-[14px] text-ctxa-ink-secondary leading-[1.45]">
            {{ subheading }}
          </text>
        </slot>
      </view>
      <slot />
    </view>
    <slot name="overlay" :height="overlayHeight" />
  </view>
</template>

<style>
/* #ifdef H5 */
body.ctxa-dialog-open {
  overflow: hidden;
}
/* #endif */

/* The blur itself is constant (inline, so the prefixed form survives minification); only opacity animates. */
.ctxa-dialog-layer--animated .ctxa-dialog-scrim {
  animation: ctxa-dialog-scrim-enter 220ms var(--ctxa-ease) both;
}

.ctxa-dialog-layer--animated .ctxa-dialog-panel {
  animation: ctxa-dialog-enter 220ms var(--ctxa-ease) both;
}
.ctxa-dialog-layer--completion.ctxa-dialog-layer--animated .ctxa-dialog-panel {
  animation: ctxa-completion-unfold 620ms cubic-bezier(.16, 1, .3, 1) both;
  transform-origin: 50% 80%;
}
.ctxa-dialog-layer--completion.ctxa-dialog-layer--animated .ctxa-dialog-scrim {
  animation-duration: 160ms;
}
@keyframes ctxa-completion-unfold {
  0% { opacity: .2; transform: translateY(34px) rotate(-4deg) scale(.91); }
  65% { opacity: 1; transform: translateY(-2px) rotate(.4deg) scale(1.005); }
  100% { opacity: 1; transform: none; }
}

.ctxa-dialog-layer--closing {
  pointer-events: none;
}

.ctxa-dialog-layer--closing .ctxa-dialog-scrim {
  animation: ctxa-dialog-scrim-exit 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

.ctxa-dialog-layer--closing .ctxa-dialog-panel {
  animation: ctxa-dialog-exit 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

.ctxa-dialog-panel__disc {
  background: rgba(8, 10, 8, 0.46);
}

/* #ifdef H5 */
.ctxa-dialog-panel__close:focus-visible {
  border-radius: var(--ctxa-radius-sm);
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}
/* #endif */

@keyframes ctxa-dialog-enter {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0) scale(0.98);
  }

  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes ctxa-dialog-exit {
  from {
    opacity: 1;
    transform: none;
  }

  to {
    opacity: 0;
    transform: translate3d(0, 6px, 0) scale(0.98);
  }
}

@keyframes ctxa-dialog-scrim-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes ctxa-dialog-scrim-exit {
  from {
    opacity: 1;
  }

  to {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-dialog-layer--completion.ctxa-dialog-layer--animated .ctxa-dialog-panel,
  .ctxa-dialog-layer .ctxa-dialog-scrim,
  .ctxa-dialog-layer .ctxa-dialog-panel {
    animation: none;
  }
}
</style>
