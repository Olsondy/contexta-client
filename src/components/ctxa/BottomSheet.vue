<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'

import { useBadgeCelebrationBlocker } from '@/composables/useBadgeCelebrations'
import { useNativeTabBarOverlay } from '@/composables/useNativeTabBar'
import { usePreferenceStore } from '@/stores/preferences'

const props = defineProps<{
  open: boolean
  title: string
  subtitle?: string
  /** Prevent gesture dismissal while the parent is saving a form. */
  dragDisabled?: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

// Matches the CSS exit animation and the WXS drag exit.
const EXIT_MS = 220

// The layer outlives `open` by one exit animation.
const rendered = ref(props.open)
const closing = computed(() => rendered.value && !props.open)
useNativeTabBarOverlay(() => rendered.value)
useBadgeCelebrationBlocker(() => rendered.value)

const preferences = usePreferenceStore()
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)

const dragSession = ref(0)
const reducedMotion = ref(false)
const dragSettings = computed(() => ({
  session: dragSession.value,
  disabled: Boolean(props.dragDisabled) || closing.value,
  reducedMotion: reducedMotion.value,
}))
let dismissTimer: ReturnType<typeof setTimeout> | undefined
let exitTimer: ReturnType<typeof setTimeout> | undefined
// WXS has already moved a dragged sheet off screen; do not replay the exit.
let exitedByDrag = false

function cancelDragDismiss() {
  if (dismissTimer !== undefined)
    clearTimeout(dismissTimer)
  dismissTimer = undefined
}

function cancelExit() {
  if (exitTimer !== undefined)
    clearTimeout(exitTimer)
  exitTimer = undefined
}

// WXS only crosses into the logic layer once, after deciding to dismiss.
function onDragDismiss({ session, duration }: { session: number, duration: number }) {
  if (!props.open || props.dragDisabled || session !== dragSession.value || dismissTimer !== undefined)
    return

  dismissTimer = setTimeout(async () => {
    dismissTimer = undefined
    if (!props.open || props.dragDisabled || session !== dragSession.value)
      return
    exitedByDrag = true
    emit('close')
    await nextTick()
    exitedByDrag = false
    // A parent may reject closing (e.g. a save just started); restore the visible sheet.
    if (props.open && session === dragSession.value)
      dragSession.value++
  }, duration)
}

defineExpose({ onDragDismiss })

let readReducedMotion = () => false
// #ifdef H5
readReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif

watch(() => props.open, (open) => {
  cancelDragDismiss()
  cancelExit()
  if (open) {
    rendered.value = true
    dragSession.value++
    reducedMotion.value = readReducedMotion()
    return
  }
  if (!rendered.value)
    return
  if (exitedByDrag || reducedMotion.value) {
    rendered.value = false
    return
  }
  exitTimer = setTimeout(() => {
    exitTimer = undefined
    rendered.value = false
  }, EXIT_MS)
}, { immediate: true, flush: 'sync' })

watch(() => props.dragDisabled, (disabled) => {
  if (disabled)
    cancelDragDismiss()
})

type FocusableTemplateRef = HTMLElement | { $el?: unknown }

const closeButton = ref<FocusableTemplateRef | null>(null)
const sheetPanel = ref<FocusableTemplateRef | null>(null)
function close() {
  if (!props.open)
    return
  cancelDragDismiss()
  emit('close')
}

onUnmounted(() => {
  cancelDragDismiss()
  cancelExit()
})

// #ifdef H5
let previousFocus: HTMLElement | null = null
let bodyAlreadyLocked = false
let isListeningForKeydown = false

function focusTemplateRef(target: FocusableTemplateRef | null) {
  const element = target instanceof HTMLElement
    ? target
    : target?.$el

  if (element instanceof HTMLElement)
    element.focus()
}

function templateElement(target: FocusableTemplateRef | null) {
  const element = target instanceof HTMLElement
    ? target
    : target?.$el

  return element instanceof HTMLElement ? element : null
}

function handleDialogKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    close()
    return
  }

  if (event.key !== 'Tab')
    return

  const panel = templateElement(sheetPanel.value)
  if (!panel)
    return

  const focusable = [...panel.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter(element => element.getAttribute('aria-hidden') !== 'true')
  if (focusable.length === 0)
    return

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
}

function startListeningForKeydown() {
  if (isListeningForKeydown)
    return

  window.addEventListener('keydown', handleDialogKeydown)
  isListeningForKeydown = true
}

function stopListeningForKeydown() {
  if (!isListeningForKeydown)
    return

  window.removeEventListener('keydown', handleDialogKeydown)
  isListeningForKeydown = false
}

watch(() => props.open, async (open) => {
  if (open) {
    previousFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    bodyAlreadyLocked = document.body.classList.contains('ctxa-sheet-open')
    document.body.classList.add('ctxa-sheet-open')
    startListeningForKeydown()
    await nextTick()
    focusTemplateRef(closeButton.value)
    return
  }

  stopListeningForKeydown()
  if (!bodyAlreadyLocked)
    document.body.classList.remove('ctxa-sheet-open')
  previousFocus?.focus()
  previousFocus = null
})

onUnmounted(() => {
  stopListeningForKeydown()
  if (!bodyAlreadyLocked)
    document.body.classList.remove('ctxa-sheet-open')
})
// #endif
</script>

<script module="sheetDrag" lang="wxs">
/* eslint-disable no-var, vars-on-top, prefer-template, object-shorthand, unicorn/prefer-number-properties -- WXS requires ES5 declarations, strings and object properties. */
// WXS intentionally uses ES5. Gesture state belongs to each component instance;
// touchmove only writes view-layer styles, never calls back into Vue/setData.
var RETURN_DURATION = 220
var EXIT_DURATION = 220
var RETURN_VELOCITY = 0.2
var EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
var EXIT_EASING = 'cubic-bezier(0.4, 0, 1, 1)'

function currentState(owner) {
  return owner.getState().sheetDrag
}

function panel(owner) {
  return owner.selectComponent('.ctxa-sheet')
}

function backdrop(owner) {
  return owner.selectComponent('.ctxa-sheet__scrim')
}

function restore(owner, state, immediate) {
  state.dragging = false
  state.closing = false
  state.offset = 0
  var duration = immediate || state.reducedMotion ? 0 : RETURN_DURATION
  var sheet = panel(owner)
  var scrim = backdrop(owner)
  if (sheet) {
    sheet.setStyle({
      animation: 'none',
      transition: 'transform ' + duration + 'ms ' + EASING,
      transform: 'translate3d(0, 0, 0)',
    })
  }
  if (scrim) {
    scrim.setStyle({
      animation: 'none',
      transition: 'opacity ' + duration + 'ms ' + EASING,
      opacity: 1,
    })
  }
}

function configure(settings, previous, owner) {
  var container = owner.getState()
  var state = container.sheetDrag
  // A freshly mounted v-if node has clean styles; preserve its entrance.
  if (!state || state.session !== settings.session) {
    if (state && previous)
      restore(owner, state, true)
    container.sheetDrag = {
      session: settings.session,
      disabled: settings.disabled,
      reducedMotion: settings.reducedMotion,
      dragging: false,
      closing: false,
      offset: 0,
    }
    return
  }
  state.disabled = settings.disabled
  state.reducedMotion = settings.reducedMotion
  if (state.disabled && (state.dragging || state.closing))
    restore(owner, state, true)
}

// Some hosts do not run the property observer on the initial conditional mount.
// Read the current settings from the handle on each touch event as a fallback.
function syncTouchSettings(event, owner) {
  var settings = event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.dragSettings
  if (settings) {
    var state = currentState(owner)
    configure(settings, state ? { session: state.session } : null, owner)
  }
}

function findTouch(touches, identifier) {
  if (!touches)
    return
  for (var i = 0; i < touches.length; i++) {
    if (touches[i].identifier === identifier)
      return touches[i]
  }
}

// Read once at the start, including when interrupting a return transition.
// This is the WXS ComponentDescriptor API, not browser getComputedStyle.
function translateY(transform) {
  if (!transform || transform === 'none')
    return 0
  var values = transform.substring(transform.indexOf('(') + 1, transform.indexOf(')')).split(',')
  if (transform.indexOf('matrix3d') === 0)
    return parseFloat(values[13]) || 0
  if (transform.indexOf('matrix') === 0)
    return parseFloat(values[5]) || 0
  return parseFloat(values[1]) || 0
}

function touchstart(event, owner) {
  syncTouchSettings(event, owner)
  var state = currentState(owner)
  if (!state || state.disabled || state.closing)
    return false
  if (!event.touches || event.touches.length !== 1) {
    restore(owner, state, false)
    return false
  }
  var sheet = panel(owner)
  if (!sheet || !sheet.getComputedStyle)
    return false
  var styles = sheet.getComputedStyle(['height', 'transform'])
  var touch = event.touches[0]
  state.height = parseFloat(styles.height) || 320
  state.offset = translateY(styles.transform)
  state.startOffset = state.offset
  state.identifier = touch.identifier
  state.startX = touch.pageX
  state.startY = touch.pageY
  state.lastY = touch.pageY
  state.lastTime = event.timeStamp
  state.lastMoveTime = event.timeStamp
  state.velocity = 0
  state.axis = ''
  state.dragging = true
  sheet.setStyle({
    animation: 'none',
    transition: 'none',
    transform: 'translate3d(0, ' + state.offset + 'px, 0)',
  })
  return false
}

function update(event, touch, owner, state) {
  var dy = touch.pageY - state.startY
  var dx = touch.pageX - state.startX
  if (!state.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 6) {
    state.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x'
  }
  if (state.axis !== 'y')
    return
  var elapsed = event.timeStamp - state.lastTime
  if (touch.pageY !== state.lastY && elapsed > 0) {
    state.velocity = (touch.pageY - state.lastY) / elapsed
    state.lastMoveTime = event.timeStamp
    state.lastTime = event.timeStamp
    state.lastY = touch.pageY
  }
  var offset = state.startOffset + dy
  // Upward resistance is bounded to 24px, without expanding the sheet.
  state.offset = offset < 0 ? offset / (1 + Math.abs(offset) / 24) : offset
  var sheet = panel(owner)
  var scrim = backdrop(owner)
  if (sheet) {
    sheet.setStyle({
      animation: 'none',
      transition: 'none',
      transform: 'translate3d(0, ' + state.offset + 'px, 0)',
    })
  }
  if (scrim) {
    scrim.setStyle({
      animation: 'none',
      transition: 'none',
      opacity: Math.max(0.25, 1 - Math.max(0, state.offset) / state.height),
    })
  }
}

function touchmove(event, owner) {
  syncTouchSettings(event, owner)
  var state = currentState(owner)
  if (!state || !state.dragging)
    return false
  var touch = findTouch(event.touches, state.identifier)
  if (!touch || event.touches.length !== 1 || state.disabled) {
    restore(owner, state, false)
    return false
  }
  update(event, touch, owner, state)
  return false
}

function touchend(event, owner) {
  syncTouchSettings(event, owner)
  var state = currentState(owner)
  if (!state || !state.dragging)
    return false
  var touch = findTouch(event.changedTouches, state.identifier)
  if (!touch || state.disabled) {
    restore(owner, state, false)
    return false
  }
  update(event, touch, owner, state)
  var threshold = Math.max(64, Math.min(120, state.height * 0.25))
  var velocity = event.timeStamp - state.lastMoveTime <= 80 ? state.velocity : 0
  // Pushing back up before letting go means the learner changed their mind.
  var dismiss = state.axis === 'y'
    && velocity > -RETURN_VELOCITY
    && (state.offset >= threshold || (state.offset >= 24 && velocity >= 0.65))
  if (!dismiss) {
    restore(owner, state, false)
    return false
  }
  state.dragging = false
  state.closing = true
  var duration = state.reducedMotion ? 0 : EXIT_DURATION
  panel(owner).setStyle({
    animation: 'none',
    transition: 'transform ' + duration + 'ms ' + EXIT_EASING,
    transform: 'translate3d(0, 100%, 0)',
  })
  var scrim = backdrop(owner)
  if (scrim)
    scrim.setStyle({ animation: 'none', transition: 'opacity ' + duration + 'ms ' + EXIT_EASING, opacity: 0 })
  owner.callMethod('onDragDismiss', { session: state.session, duration: duration })
  return false
}

function touchcancel(event, owner) {
  var state = currentState(owner)
  if (state && state.dragging)
    restore(owner, state, false)
  return false
}

module.exports = {
  configure: configure,
  touchstart: touchstart,
  touchmove: touchmove,
  touchend: touchend,
  touchcancel: touchcancel,
}
/* eslint-enable no-var, vars-on-top, prefer-template, object-shorthand, unicorn/prefer-number-properties */
</script>

<template>
  <view
    v-if="rendered"
    class="ctxa-sheet-layer fixed inset-0 z-50 flex items-end justify-center"
    :class="[themeClass, { 'ctxa-sheet-layer--closing': closing }]"
    :drag-settings="dragSettings"
    :change:drag-settings="sheetDrag.configure"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
  >
    <view
      class="ctxa-sheet__scrim absolute inset-0 bg-ctxa-scrim"
      style="-webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px);"
      aria-hidden="true"
      @touchmove.stop.prevent
      @tap="close"
    />

    <!-- The panel swallows touchmove so the page behind never scrolls; only the scroll-view body scrolls. -->
    <view ref="sheetPanel" class="ctxa-sheet relative z-1 w-full flex flex-col rounded-t-ctxa-xl bg-ctxa-surface px-ctxa-5 shadow-ctxa-sheet" @touchmove.stop>
      <view
        class="ctxa-sheet__handle h-[44px] w-full flex flex-none items-center justify-center"
        :data-drag-settings="dragSettings"
        aria-hidden="true"
        @touchstart="sheetDrag.touchstart"
        @touchmove.stop.prevent="sheetDrag.touchmove"
        @touchend="sheetDrag.touchend"
        @touchcancel="sheetDrag.touchcancel"
      >
        <view class="h-ctxa-1 w-ctxa-10 rounded-ctxa-round bg-ctxa-line-strong" />
      </view>

      <view class="min-h-[52px] flex flex-none items-center justify-between gap-ctxa-4">
        <!-- The title drags too; the close button stays outside so its tap is never swallowed. -->
        <view
          class="min-h-[52px] min-w-0 flex flex-1 flex-col justify-center gap-ctxa-1"
          :data-drag-settings="dragSettings"
          @touchstart="sheetDrag.touchstart"
          @touchmove.stop.prevent="sheetDrag.touchmove"
          @touchend="sheetDrag.touchend"
          @touchcancel="sheetDrag.touchcancel"
        >
          <text class="overflow-wrap-anywhere text-[23px] text-ctxa-ink font-700 leading-[1.3] tracking-[-0.03em]">
            {{ title }}
          </text>
          <text v-if="subtitle" class="block text-[13px] text-ctxa-ink-secondary leading-[1.5]">
            {{ subtitle }}
          </text>
        </view>
        <view
          ref="closeButton"
          class="ctxa-sheet__close h-[44px] w-[44px] flex flex-none items-center justify-center border-0 bg-transparent p-0 text-[19px] text-ctxa-ink-secondary -mr-ctxa-3"
          aria-label="关闭"
          role="button"
          tabindex="0"
          @tap="close"
        >
          <view class="i-hugeicons-cancel-01" aria-hidden="true" />
        </view>
      </view>

      <scroll-view scroll-y class="ctxa-sheet__body">
        <view class="pb-[calc(var(--ctxa-space-6)+env(safe-area-inset-bottom))]">
          <slot />
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<style scoped>
/* #ifdef H5 */
:global(body.ctxa-sheet-open) {
  overflow: hidden;
}
/* #endif */

.ctxa-sheet {
  animation: ctxa-sheet-enter 320ms var(--ctxa-ease) both;
}

/* The blur itself is constant (inline, so the prefixed form survives minification); only opacity animates. */
.ctxa-sheet__scrim {
  animation: ctxa-sheet-scrim-enter 320ms var(--ctxa-ease) both;
}

.ctxa-sheet-layer--closing {
  pointer-events: none;
}

/* !important outranks the inline styles a finished drag leaves behind. */
.ctxa-sheet-layer--closing .ctxa-sheet {
  animation: ctxa-sheet-exit 220ms cubic-bezier(0.4, 0, 1, 1) both !important;
}

.ctxa-sheet-layer--closing .ctxa-sheet__scrim {
  animation: ctxa-sheet-scrim-exit 220ms cubic-bezier(0.4, 0, 1, 1) both !important;
}

/* Cover the bottom edge while the sheet resists an upward pull (at most 24px). */
.ctxa-sheet::after {
  position: absolute;
  right: 0;
  bottom: -25px;
  left: 0;
  height: 25px;
  background: inherit;
  content: '';
}

.ctxa-sheet__handle {
  touch-action: none;
  cursor: grab;
}

.ctxa-sheet__handle:active {
  cursor: grabbing;
}

/* Body scrolling never starts a drag; only the handle owns the touch chain.
   82vh sheet minus the 44px handle and 52px title row. */
.ctxa-sheet__body {
  max-height: calc(82vh - 96px);
  overscroll-behavior: contain;
}

.ctxa-sheet__close {
  cursor: pointer;
}

.ctxa-sheet__close:focus-visible {
  border-radius: var(--ctxa-radius-sm);
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -3px;
}

@keyframes ctxa-sheet-enter {
  from {
    transform: translate3d(0, 100%, 0);
  }

  to {
    transform: none;
  }
}

@keyframes ctxa-sheet-exit {
  from {
    transform: none;
  }

  to {
    transform: translate3d(0, 100%, 0);
  }
}

@keyframes ctxa-sheet-scrim-enter {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@keyframes ctxa-sheet-scrim-exit {
  from {
    opacity: 1;
  }

  to {
    opacity: 0;
  }
}

/* #ifdef H5 */
@media (min-height: 879px) {
  .ctxa-sheet__body {
    max-height: 624px;
  }
}

@media (min-width: 481px) {
  .ctxa-sheet-layer {
    inset: 20px auto;
    width: 440px;
  }

  .ctxa-sheet {
    border-radius: var(--ctxa-radius-xl);
  }
}
/* #endif */

@media (prefers-reduced-motion: reduce) {
  .ctxa-sheet,
  .ctxa-sheet__scrim,
  .ctxa-sheet-layer--closing .ctxa-sheet,
  .ctxa-sheet-layer--closing .ctxa-sheet__scrim {
    animation: none !important;
    transition: none !important;
  }
}
</style>
