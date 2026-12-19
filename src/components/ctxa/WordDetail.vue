<script setup lang="ts">
import type { WordFanFrame } from './WordFan.vue'
import { computed, getCurrentInstance, nextTick, onUnmounted, ref, watch } from 'vue'
import { useNativeTabBarOverlay } from '@/composables/useNativeTabBar'
import { usePreferenceStore } from '@/stores/preferences'

// WeChat wraps a component in a host node with no size; without it the root cannot fill its parent.
defineOptions({ options: { virtualHost: true } })

const props = defineProps<{
  open: boolean
  /** The card the page grows out of and folds back into. */
  frame: WordFanFrame | null
  hasNeighbours: boolean
  reducedMotion?: boolean
  /** Bumped once to lean toward the next word, teaching the sideways swipe. */
  nudgeKey?: number
}>()

const emit = defineEmits<{
  /** The learner asked to go back (scrim tap). */
  close: []
  /** The neighbour has settled in the middle: show the next or previous word now. */
  step: [direction: 1 | -1]
  /** Fully folded back; the card can show again. */
  closed: []
}>()

// Client ADR 0042 timings.
const OPEN_MS = 460
const CLOSE_MS = 400
// After the fold the fan card is already shown beneath; the blank page card fades off it.
const HANDOFF_MS = 160
const CONTENT_DELAY_MS = 160
const STEP_MS = 320
const GAP = -6
const NEIGHBOUR_SCALE = 0.94

const instance = getCurrentInstance()
const preferences = usePreferenceStore()
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)
// Previous, current and next, in paint order (the current card above its neighbours).
// Five slots: the two beyond each neighbour wait off screen, so a swipe slides the next neighbour into
// the edge instead of it popping in after the rebuild. Paint order puts the current card on top.
const slotOffsets = [-2, 2, -1, 1, 0] as const
const slotNames: Record<number, string> = { [-2]: 'prev2', [-1]: 'prev', 1: 'next', 2: 'next2' }
// A one-time lean toward the next word: out, then back with a small spring (driven from here,
// since WXS has no timers).
const leanState = ref({ offset: 0, ms: 0, easing: '' })
const rendered = ref(false)
const measured = ref(false)
const contentShown = ref(false)
const neighboursShown = ref(false)
const scrimShown = ref(false)
const bgStyle = ref<Record<string, string>>({})
const slotWidth = ref(0)
const slotKey = ref(0)
let pageRect: { left: number, top: number, width: number, height: number } | null = null
const timers = new Set<ReturnType<typeof setTimeout>>()

useNativeTabBarOverlay(() => rendered.value)

function later(fn: () => void, ms: number) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    fn()
  }, ms)
  timers.add(timer)
}

function clearTimers() {
  timers.forEach(clearTimeout)
  timers.clear()
}

/** The transform that makes the full page look like the card in the fan. */
function flipTransform(frame: WordFanFrame) {
  if (!pageRect)
    return 'none'
  const pageCenterX = pageRect.left + pageRect.width / 2
  const pageCenterY = pageRect.top + pageRect.height / 2
  const dx = frame.centerX - pageCenterX
  const dy = frame.centerY - pageCenterY
  return `translate3d(${dx}px, ${dy}px, 0) rotate(${frame.rotate}deg) scale(${frame.width / pageRect.width}, ${frame.height / pageRect.height})`
}

function measurePage(): Promise<void> {
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select('.ctxa-word-detail__slots')
      .boundingClientRect((rect) => {
        const box = rect as { left?: number, top?: number, width?: number, height?: number } | null
        if (box?.width && box.height && box.left !== undefined && box.top !== undefined) {
          pageRect = { left: box.left, top: box.top, width: box.width, height: box.height }
          slotWidth.value = box.width
        }
        resolve()
      })
      .exec()
  })
}

async function playOpen() {
  clearTimers()
  rendered.value = true
  measured.value = false
  contentShown.value = false
  neighboursShown.value = false
  scrimShown.value = false
  await nextTick()
  await measurePage()
  if (!props.open)
    return
  const animate = !props.reducedMotion && Boolean(props.frame && pageRect)
  bgStyle.value = animate ? { transition: 'none', transform: flipTransform(props.frame!) } : { transition: 'none', transform: 'none' }
  measured.value = true
  scrimShown.value = true
  later(() => {
    bgStyle.value = { transition: animate ? `transform ${OPEN_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : 'none', transform: 'none' }
    later(() => contentShown.value = true, animate ? CONTENT_DELAY_MS : 0)
    later(() => neighboursShown.value = true, animate ? OPEN_MS : 0)
  }, 34)
}

function playClose() {
  clearTimers()
  contentShown.value = false
  neighboursShown.value = false
  scrimShown.value = false
  const animate = !props.reducedMotion && Boolean(props.frame && pageRect)
  bgStyle.value = animate
    ? { transition: `transform ${CLOSE_MS}ms cubic-bezier(0.4, 0, 0.2, 1)`, transform: flipTransform(props.frame!) }
    : { transition: 'none', transform: 'none' }
  later(() => {
    // The fan card shows at once under the landed page card, which then fades away, so the word
    // appears in place instead of a blank card waiting for the fan card to fade in.
    emit('closed')
    if (animate)
      bgStyle.value = { ...bgStyle.value, transition: `opacity ${HANDOFF_MS}ms ease`, opacity: '0' }
    later(() => {
      rendered.value = false
      measured.value = false
      bgStyle.value = {}
    }, animate ? HANDOFF_MS : 0)
  }, animate ? CLOSE_MS : 180)
}

watch(() => props.open, (open) => {
  if (open)
    void playOpen()
  else if (rendered.value)
    playClose()
}, { immediate: true })

// WXS has slid the neighbour into the middle. Swap the words and rebuild the three slots in the same
// render: fresh nodes carry none of the drag's view-layer styles, so they sit back in their base places
// without depending on a WXS observer (WeChat may never call it for a conditionally mounted node).
function onStep({ direction }: { direction: 1 | -1 }) {
  later(() => {
    emit('step', direction)
    slotKey.value++
  }, props.reducedMotion ? 0 : STEP_MS + 10)
}

defineExpose({ onStep })

const settings = computed(() => ({
  width: slotWidth.value + GAP,
  scale: NEIGHBOUR_SCALE,
  enabled: props.hasNeighbours && contentShown.value,
  reducedMotion: Boolean(props.reducedMotion),
  stepMs: STEP_MS,
}))

watch(() => props.nudgeKey, (key, previous) => {
  if (!key || key === previous || props.reducedMotion || !props.hasNeighbours)
    return
  leanState.value = { offset: -40, ms: 360, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
  later(() => leanState.value = { offset: 0, ms: 460, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }, 380)
  later(() => leanState.value = { offset: 0, ms: 0, easing: '' }, 880)
})

function slotStyle(offset: number) {
  const distance = slotWidth.value + GAP
  // The one-time lean moves the current card and its next neighbour together (fresh nodes only).
  const lean = offset < 0 ? 0 : leanState.value.offset
  const transition = leanState.value.ms ? `transform ${leanState.value.ms}ms ${leanState.value.easing}` : 'none'
  return offset === 0
    ? { transform: `translate3d(${lean}px, 0, 0)`, transition }
    : { transform: `translate3d(${offset * distance + lean}px, 0, 0) scale(${NEIGHBOUR_SCALE})`, transition }
}

onUnmounted(clearTimers)
</script>

<script module="detailDrag" lang="wxs">
/* eslint-disable no-var, vars-on-top, prefer-template, object-shorthand -- WXS requires ES5 declarations, strings and object properties. */
// The five cards follow a horizontal drag on the view layer; vertical drags stay with the reading.
var COMMIT_DISTANCE = 72
var FLICK_DISTANCE = 30
var FLICK_MS = 260
var AXIS_LOCK = 10
var SETTLE = 'cubic-bezier(0.2, 0.8, 0.3, 1)'
var SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'

function slots(owner) {
  return [
    owner.selectComponent('.ctxa-word-detail__slot--prev2'),
    owner.selectComponent('.ctxa-word-detail__slot--prev'),
    owner.selectComponent('.ctxa-word-detail__slot--current'),
    owner.selectComponent('.ctxa-word-detail__slot--next'),
    owner.selectComponent('.ctxa-word-detail__slot--next2'),
  ]
}

function layout(owner, settings, dx, duration, easing) {
  var nodes = slots(owner)
  for (var i = 0; i < 5; i++) {
    var node = nodes[i]
    if (!node)
      continue
    var k = i - 2
    var x = k * settings.width + dx
    var t = Math.min(1, Math.abs(x) / settings.width)
    node.setStyle({
      transition: duration ? 'transform ' + duration + 'ms ' + easing : 'none',
      transform: 'translate3d(' + x + 'px, 0, 0) scale(' + (1 - (1 - settings.scale) * t) + ')',
    })
  }
}

function touchstart(event, owner) {
  var touch = event.touches[0]
  var state = owner.getState()
  // WeChat may skip the observer on a conditional mount; the handle always carries the settings.
  var settings = event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.detailSettings
  if (settings)
    state.settings = settings
  state.drag = { x: touch.pageX, y: touch.pageY, time: event.timeStamp, axis: '', dx: 0 }
}

function touchmove(event, owner) {
  var state = owner.getState()
  var drag = state.drag
  var settings = state.settings
  if (!drag || !settings || !settings.enabled || !settings.width)
    return
  var touch = event.touches[0]
  var dx = touch.pageX - drag.x
  var dy = touch.pageY - drag.y
  if (!drag.axis) {
    if (Math.sqrt(dx * dx + dy * dy) < AXIS_LOCK)
      return
    drag.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'
  }
  if (drag.axis !== 'x')
    return
  drag.dx = dx
  layout(owner, settings, dx, 0, '')
  return false
}

function touchend(event, owner) {
  var state = owner.getState()
  var drag = state.drag
  var settings = state.settings
  if (!drag || drag.axis !== 'x' || !settings)
    return
  drag.axis = ''
  var fast = Math.abs(drag.dx) > FLICK_DISTANCE && event.timeStamp - drag.time < FLICK_MS
  if (Math.abs(drag.dx) >= COMMIT_DISTANCE || fast) {
    var direction = drag.dx < 0 ? 1 : -1
    layout(owner, settings, -direction * settings.width, settings.reducedMotion ? 0 : settings.stepMs, SETTLE)
    owner.callMethod('onStep', { direction: direction })
  }
  else {
    layout(owner, settings, 0, settings.reducedMotion ? 0 : 300, SPRING)
  }
  return false
}

function touchcancel(event, owner) {
  var state = owner.getState()
  if (state.settings)
    layout(owner, state.settings, 0, 300, SPRING)
  if (state.drag)
    state.drag.axis = ''
}

module.exports = {
  touchstart: touchstart,
  touchmove: touchmove,
  touchend: touchend,
  touchcancel: touchcancel,
}
/* eslint-enable no-var, vars-on-top, prefer-template, object-shorthand */
</script>

<template>
  <view v-if="rendered" class="ctxa-word-detail fixed bottom-0 left-0 right-0 top-0 z-40" :class="themeClass">
    <!-- Below the app header: the home blurs and fades back; the tint alone already hides the cards. -->
    <view
      class="ctxa-word-detail__scrim absolute bottom-0 left-0 right-0"
      :class="{ 'ctxa-word-detail__scrim--shown': scrimShown }"
      aria-label="收起"
      @tap="emit('close')"
    />
    <view
      class="ctxa-word-detail__slots absolute left-[18px] right-[18px]"
      :class="{ 'ctxa-word-detail__slots--measuring': !measured }"
      :data-detail-settings="settings"
      @touchstart="detailDrag.touchstart"
      @touchmove="detailDrag.touchmove"
      @touchend="detailDrag.touchend"
      @touchcancel="detailDrag.touchcancel"
    >
      <!-- All three slots live in one keyed list: WeChat only rebuilds keyed list items, so a new key after
           each swipe gives fresh nodes without the drag's view-layer styles. -->
      <!-- Every slot is built the same way (background layer + content layer), so a neighbour that slides
           into the middle and is rebuilt as the live card keeps exactly the same geometry: no 1px shift. -->
      <view
        v-for="offset in slotOffsets"
        :key="`${offset}-${slotKey}`"
        class="ctxa-word-detail__slot absolute bottom-0 left-0 right-0 top-0"
        :class="offset === 0
          ? 'ctxa-word-detail__slot--current'
          : ['ctxa-word-detail__neighbour', `ctxa-word-detail__slot--${slotNames[offset]}`, { 'ctxa-word-detail__neighbour--shown': neighboursShown && hasNeighbours }]"
        :style="slotStyle(offset)"
        :aria-hidden="offset !== 0"
      >
        <view class="ctxa-word-detail__bg absolute bottom-0 left-0 right-0 top-0 border border-ctxa-line rounded-[20px] border-solid bg-ctxa-surface" :style="offset === 0 ? bgStyle : undefined" />
        <view class="ctxa-word-detail__content absolute bottom-0 left-0 right-0 top-0 overflow-hidden rounded-[20px]" :class="{ 'ctxa-word-detail__content--shown': offset !== 0 || contentShown }">
          <slot v-if="offset === 0" name="current" />
          <slot v-else-if="offset === -1" name="prev" />
          <slot v-else-if="offset === 1" name="next" />
          <slot v-else-if="offset === -2" name="prev2" />
          <slot v-else name="next2" />
        </view>
      </view>
    </view>
    <view class="ctxa-word-detail__action absolute left-[18px] right-[18px]" :class="{ 'ctxa-word-detail__action--shown': contentShown }">
      <slot name="action" />
    </view>
  </view>
</template>

<style scoped>
.ctxa-word-detail__scrim {
  top: var(--ctxa-app-header-space);
  background: rgba(240, 240, 238, 0.78);
  -webkit-backdrop-filter: blur(16px) saturate(1.1);
  backdrop-filter: blur(16px) saturate(1.1);
  opacity: 0;
  transition: opacity 380ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.ctxa-theme-dark .ctxa-word-detail__scrim {
  background: rgba(18, 20, 18, 0.74);
}

.ctxa-word-detail__scrim--shown {
  opacity: 1;
}

.ctxa-word-detail__slots {
  top: calc(var(--ctxa-app-header-space) + 4px);
  /* The tab bar steps away while a word is open; its band holds the practice action instead. */
  bottom: calc(84px + env(safe-area-inset-bottom));
}

.ctxa-word-detail__action {
  bottom: calc(18px + env(safe-area-inset-bottom));
  opacity: 0;
  transform: translate3d(0, 24px, 0);
  transition: opacity 240ms ease, transform 380ms cubic-bezier(0.16, 1, 0.3, 1);
}

/* Rises into the dock's place after the card has opened, like the answer page's nav / action swap. */
.ctxa-word-detail__action--shown {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  transition-delay: 160ms;
}

.ctxa-word-detail__slots--measuring {
  opacity: 0;
}

.ctxa-word-detail__bg {
  transform-origin: 50% 50%;
  box-shadow: 0 14px 40px rgba(8, 10, 8, 0.22);
}

.ctxa-word-detail__neighbour {
  opacity: 0;
  transition: opacity 260ms ease;
  pointer-events: none;
}

.ctxa-word-detail__neighbour--shown {
  opacity: 1;
}

.ctxa-word-detail__content {
  opacity: 0;
  transition: opacity 220ms ease;
}

.ctxa-word-detail__content--shown {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-word-detail__scrim,
  .ctxa-word-detail__neighbour,
  .ctxa-word-detail__content,
  .ctxa-word-detail__action {
    transition: none;
  }
}
</style>
