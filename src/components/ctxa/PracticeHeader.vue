<script setup lang="ts">
import type { LearningWordTrack } from '@/domain/learning-content'
import { wordDisplaySize, wordPronunciations } from '@/domain/word-display'

// Client ADR 0044 §1: back and actions on row 1, the word on row 2, phonetics on row 3; scrolling the content
// collapses the header to one row (back and word) and follows the finger. The collapse runs in the WXS module
// below because page scroll events reach Vue too late to track a finger.
defineOptions({ options: { styleIsolation: 'apply-shared' } })

const props = defineProps<{
  word: string
  phonetics: LearningWordTrack['phonetics']
  audio: { id: string | null, status: 'idle' | 'loading' | 'playing' }
  /** A new value starts the content from the top with the header open (another question or view). */
  resetKey: string
  /** While the question loads, word and phonetics are placeholders in their final rows; back already works. */
  loading?: boolean
}>()
const emit = defineEmits<{ back: [], play: [audioAssetId: string] }>()

const HEADER_ROW = 44
// The phonetics row tucks 14px under the word row so the two read as one group.
const HEADER_PRON_TOP = HEADER_ROW + 2 + HEADER_ROW - 14
const HEADER_FULL = HEADER_PRON_TOP + 40
const HEADER_RANGE = HEADER_FULL - HEADER_ROW
const SETTLE_DELAY_MS = 160

const instance = getCurrentInstance()
const frame = readFrame()
const naturalWidth = ref(0)
const scrollTarget = ref(0)
const scrollAnimated = ref(false)
const baseSize = computed(() => wordDisplaySize(props.word))
const pronunciations = computed(() => wordPronunciations(props.phonetics))
const resetSeq = ref(0)
// Where an in-place reveal left the content (-1: nowhere); the header must not settle it away from there.
const heldAt = ref(-1)
// Extra space after content too short to scroll that far.
const room = ref(0)
const geo = computed(() => ({
  top: frame.top,
  width: frame.width,
  viewport: frame.height,
  capsuleLeft: frame.capsuleLeft,
  base: baseSize.value,
  natural: naturalWidth.value,
  reducedMotion: frame.reducedMotion,
  seq: resetSeq.value,
  hold: heldAt.value,
}))
let settleTimer: ReturnType<typeof setTimeout> | undefined
let measurement = 0

function readFrame() {
  let top = 10
  let width = 375
  let height = 667
  let capsuleLeft = width - 12
  let reducedMotion = false
  // #ifdef MP-WEIXIN
  const menu = wx.getMenuButtonBoundingClientRect()
  const windowInfo = wx.getWindowInfo()
  width = windowInfo.windowWidth
  height = windowInfo.windowHeight
  top = menu.top + (menu.height - HEADER_ROW) / 2
  capsuleLeft = menu.left
  // #endif
  // #ifdef H5
  if (typeof window !== 'undefined') {
    width = Math.min(window.innerWidth, 440)
    height = window.innerHeight
    capsuleLeft = width - 12
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  // #endif
  return { top, width, height, capsuleLeft, reducedMotion }
}

function measureWord() {
  const current = ++measurement
  nextTick(() => {
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select('.ctxa-practice-header__probe')
      .boundingClientRect((rect) => {
        const width = (Array.isArray(rect) ? rect[0] : rect)?.width
        if (current === measurement && width)
          naturalWidth.value = width
      })
      .exec()
  })
}

async function scrollTo(target: number, from: number, animated: boolean) {
  scrollAnimated.value = animated
  scrollTarget.value = from === target ? target + 1 : from
  await nextTick()
  scrollTarget.value = target
}

/**
 * Called by the WXS module while the content rests inside the collapse range: settle to the nearer end.
 * A position outside the range (the content left it, or a finger came back) drops a pending settle, so a
 * late settle never pulls the content back from where a fling took it.
 */
function onHeaderSettle(payload: { y: number }) {
  clearTimeout(settleTimer)
  if (!(payload.y > 0 && payload.y < HEADER_RANGE))
    return
  settleTimer = setTimeout(() => {
    void scrollTo(payload.y < HEADER_RANGE / 2 ? 0 : HEADER_RANGE, payload.y, !frame.reducedMotion)
  }, SETTLE_DELAY_MS)
}

function measureContent(): Promise<{ scrollTop: number, viewport: number, content: number } | null> {
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select('.ctxa-practice-header__scroll')
      .fields({ scrollOffset: true, size: true }, () => {})
      .select('.ctxa-practice-header__content')
      .fields({ size: true }, () => {})
      .exec((nodes: ({ scrollTop?: number, height?: number } | null)[]) => {
        const [scroll, content] = nodes ?? []
        resolve(typeof scroll?.scrollTop === 'number' && scroll.height && content?.height
          ? { scrollTop: scroll.scrollTop, viewport: scroll.height, content: content.height }
          : null)
      })
  })
}

/**
 * Prepares moving the content up by the height about to open above a choice. The caller runs the
 * returned function together with the change that opens it, so both reach the screen in one update.
 */
async function prepareShift(distance: number): Promise<(() => void) | null> {
  const before = await measureContent()
  if (!before)
    return null
  return () => {
    clearTimeout(settleTimer)
    const target = Math.round(before.scrollTop + distance)
    const seq = resetSeq.value
    heldAt.value = target
    room.value = Math.max(0, target + before.viewport - before.content)
    scrollAnimated.value = false
    // The property keeps its last value while the learner scrolls; an equal value would not scroll.
    scrollTarget.value = scrollTarget.value === target ? target + 1 : target
    if (room.value)
      void trimRoom(target, seq)
  }
}

/** The opened text usually fills most of the room; what is left over below the view goes again. */
async function trimRoom(target: number, seq: number) {
  await nextTick()
  const after = await measureContent()
  if (after && seq === resetSeq.value)
    room.value = Math.max(0, room.value - Math.max(0, Math.floor(after.content - after.viewport - target)))
}

function releaseRoom() {
  room.value = 0
}
defineExpose({ onHeaderSettle, prepareShift, releaseRoom })

watch(() => props.word, measureWord, { immediate: true })
watch(() => props.resetKey, (key, previous) => {
  if (previous === undefined || key === previous)
    return
  clearTimeout(settleTimer)
  resetSeq.value++
  heldAt.value = -1
  room.value = 0
  void scrollTo(0, 1, false)
})
onUnmounted(() => clearTimeout(settleTimer))

function audioStatus(id: string | null) {
  return id && props.audio.id === id ? props.audio.status : 'idle'
}
</script>

<script module="practiceHeader" lang="wxs">
/* eslint-disable no-var, vars-on-top, prefer-template, object-shorthand -- WXS requires ES5 declarations, strings and object properties. */
// Geometry from the settled prototype (contexta-resources: assets/client/prototypes/practice/challenge-share/word-header.html).
var ROW = 44
var GAP = 2
var FULL = 116
var RANGE = 72
var TARGET = 21
var WORD_LEFT = 20
var WORD_X = 58
var REVEAL_DELTA = 8
var REVEAL_MS = 260
// A fling can move the content past most of the range between two scroll events; ease that step instead of jumping.
var CATCH_UP = 0.3
var CATCH_UP_MS = 140
var EASE = 'cubic-bezier(0.2, 0.8, 0.3, 1)'

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function seg(t, a, b) {
  return clamp01((t - a) / (b - a))
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function holder(owner) {
  var container = owner.getState()
  if (!container.header)
    container.header = { t: 0, y: 0, revealed: false, touching: false, settling: false, scrolled: false, geo: null, seq: -1 }
  return container.header
}

function paint(owner, state, duration) {
  var geo = state.geo
  if (!geo || !geo.natural)
    return
  var t = state.t
  var transition = duration ? 'transform ' + duration + 'ms ' + EASE + ', opacity ' + duration + 'ms ' + EASE : 'none'
  var rise = -(ROW + GAP)
  var s0 = Math.min(1, (geo.width - WORD_LEFT * 2) / geo.natural)
  var s1 = Math.min(TARGET / geo.base, (geo.capsuleLeft - 12 - WORD_X) / geo.natural)
  var word = owner.selectComponent('.ctxa-practice-header__word')
  var actions = owner.selectComponent('.ctxa-practice-header__actions')
  var pron = owner.selectComponent('.ctxa-practice-header__pron')
  var surface = owner.selectComponent('.ctxa-practice-header__surface')
  var out = seg(t, 0, 0.45)
  var hidden = t > 0.5 ? 'none' : 'auto'
  if (word) {
    word.setStyle({
      transition: transition,
      transform: 'translate3d(' + lerp(0, WORD_X - WORD_LEFT, t) + 'px, ' + lerp(0, rise, t) + 'px, 0) scale(' + lerp(s0, s1, t) + ')',
    })
  }
  if (actions) {
    actions.setStyle({
      'transition': transition,
      'transform': 'translate3d(0, ' + (-8 * out) + 'px, 0) scale(' + lerp(1, 0.8, out) + ')',
      'opacity': 1 - out,
      'pointer-events': hidden,
    })
  }
  if (pron) {
    pron.setStyle({
      'transition': transition,
      'transform': 'translate3d(0, ' + (rise * 0.5 * t) + 'px, 0)',
      'opacity': 1 - seg(t, 0, 0.5),
      'pointer-events': hidden,
    })
  }
  // The surface keeps its full height and slides up: a height change would re-lay out and re-blur it every frame.
  if (surface) {
    surface.setStyle({
      transition: duration ? 'transform ' + duration + 'ms ' + EASE : 'none',
      transform: 'translate3d(0, ' + (-(FULL - ROW) * t) + 'px, 0)',
    })
  }
}

function markScrolled(owner, state, y) {
  var scrolled = y > 2
  if (scrolled === state.scrolled)
    return
  state.scrolled = scrolled
  var surface = owner.selectComponent('.ctxa-practice-header__surface')
  if (!surface)
    return
  if (scrolled)
    surface.addClass('ctxa-practice-header__surface--scrolled')
  else
    surface.removeClass('ctxa-practice-header__surface--scrolled')
}

function configure(geo, previous, owner) {
  var state = holder(owner)
  state.geo = geo
  if (geo.seq !== state.seq) {
    state.seq = geo.seq
    state.t = 0
    state.y = 0
    state.revealed = false
    state.settling = false
    markScrolled(owner, state, 0)
  }
  paint(owner, state, 0)
}

// The content rests where an in-place reveal put it; settling would move the choice just tapped.
function held(state, y) {
  return state.geo && state.geo.hold >= 0 && Math.abs(y - state.geo.hold) <= 2
}

function settle(owner, state, y) {
  if (held(state, y))
    return
  state.settling = true
  owner.callMethod('onHeaderSettle', { y: y })
}

function cancelSettle(owner, state) {
  if (!state.settling)
    return
  state.settling = false
  owner.callMethod('onHeaderSettle', { y: -1 })
}

function follow(owner, state, t) {
  if (t === state.t)
    return
  var duration = Math.abs(t - state.t) > CATCH_UP ? CATCH_UP_MS : 0
  state.t = t
  paint(owner, state, duration)
}

function track(owner, state, y, scrollHeight) {
  var previous = state.y
  var delta = y - previous
  state.y = y
  // iOS bounces past the end of the content and springs back; that return is not a swipe back.
  var end = state.geo && scrollHeight ? scrollHeight - state.geo.viewport : 0
  var bouncing = end > 0 && (y > end - 1 || previous > end - 1)
  markScrolled(owner, state, y)
  if (state.geo && state.geo.reducedMotion) {
    var snapped = y > RANGE / 2 ? 1 : 0
    if (snapped !== state.t) {
      state.t = snapped
      paint(owner, state, 0)
    }
    return
  }
  if (y <= RANGE && held(state, y)) {
    cancelSettle(owner, state)
    var nearest = y > RANGE / 2 ? 1 : 0
    state.revealed = false
    if (nearest !== state.t) {
      state.t = nearest
      paint(owner, state, REVEAL_MS)
    }
    return
  }
  if (y <= RANGE) {
    var t = state.revealed ? Math.min(state.t, y / RANGE) : clamp01(y / RANGE)
    if (state.revealed && y / RANGE <= state.t)
      state.revealed = false
    follow(owner, state, t)
    if (!state.revealed && !state.touching)
      settle(owner, state, y)
    return
  }
  cancelSettle(owner, state)
  if (delta < -REVEAL_DELTA && !state.revealed && !bouncing) {
    state.revealed = true
    state.t = 0
    paint(owner, state, REVEAL_MS)
  }
  else if (delta > REVEAL_DELTA && state.revealed) {
    state.revealed = false
    state.t = 1
    paint(owner, state, REVEAL_MS)
  }
  else if (!state.revealed) {
    follow(owner, state, 1)
  }
}

function scroll(event, owner) {
  var state = holder(owner)
  if (!state.geo) {
    var geo = event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.headerGeo
    if (geo)
      configure(geo, null, owner)
  }
  track(owner, state, event.detail.scrollTop, event.detail.scrollHeight)
}

function touchstart(event, owner) {
  var state = holder(owner)
  state.touching = true
  cancelSettle(owner, state)
}

function touchend(event, owner) {
  var state = holder(owner)
  state.touching = false
  if (!state.revealed && state.y > 0 && state.y < RANGE)
    settle(owner, state, state.y)
}

module.exports = {
  configure: configure,
  scroll: scroll,
  touchstart: touchstart,
  touchend: touchend,
}
</script>

<template>
  <view class="ctxa-practice-header">
    <scroll-view
      scroll-y
      class="ctxa-practice-header__scroll h-screen w-full"
      :scroll-top="scrollTarget"
      :scroll-with-animation="scrollAnimated"
      :data-header-geo="geo"
      :change:header-geo="practiceHeader.configure"
      :header-geo="geo"
      @scroll="practiceHeader.scroll"
      @touchstart="practiceHeader.touchstart"
      @touchend="practiceHeader.touchend"
      @touchcancel="practiceHeader.touchend"
    >
      <view class="ctxa-practice-header__content" :style="{ paddingTop: `${frame.top + HEADER_FULL + 8}px`, paddingBottom: `${room}px` }">
        <slot />
      </view>
    </scroll-view>

    <view class="ctxa-practice-header__bar pointer-events-none fixed left-1/2 top-0 z-20 max-w-[440px] w-full" :style="{ height: `${frame.top + HEADER_FULL}px` }">
      <view class="ctxa-practice-header__surface pointer-events-none absolute left-0 top-0 w-full" :style="{ height: `${frame.top + HEADER_FULL}px` }" aria-hidden="true" />
      <view
        class="ctxa-practice-header__back pointer-events-auto absolute left-[12px] z-1 h-[44px] w-[44px] flex items-center justify-center text-[22px] text-[var(--ctxa-nav-ink-muted)]"
        :style="{ top: `${frame.top}px` }"
        role="button"
        tabindex="0"
        aria-label="返回"
        @tap="emit('back')"
      >
        <view class="i-hugeicons-arrow-left-02" aria-hidden="true" />
      </view>
      <view
        class="ctxa-practice-header__actions pointer-events-auto absolute z-1 h-[44px] flex items-center"
        :style="{ top: `${frame.top}px`, right: `${frame.width - frame.capsuleLeft}px` }"
      >
        <slot name="actions" />
      </view>
      <view
        v-if="loading"
        class="ctxa-practice-header__skeleton pointer-events-none absolute left-[20px] z-1 h-[24px] w-[44%] overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong"
        :style="{ top: `${frame.top + HEADER_ROW + 2 + 10}px` }"
        aria-hidden="true"
      />
      <text
        v-else
        class="ctxa-practice-header__word pointer-events-none absolute left-[20px] z-1 block whitespace-nowrap text-[var(--ctxa-nav-ink)] font-700 leading-[44px] tracking-[-0.01em]"
        :style="{ top: `${frame.top + HEADER_ROW + 2}px`, fontSize: `${baseSize}px` }"
      >
        {{ word }}
      </text>
      <text
        class="ctxa-practice-header__probe pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap font-700 tracking-[-0.01em]"
        :style="{ fontSize: `${baseSize}px` }"
        aria-hidden="true"
      >
        {{ word }}
      </text>
      <view
        class="ctxa-practice-header__pron pointer-events-auto absolute left-[20px] z-1 h-[40px] flex flex-nowrap items-center gap-[8px] overflow-hidden"
        :style="{ top: `${frame.top + HEADER_PRON_TOP}px`, maxWidth: `${frame.width - 40}px` }"
        aria-label="单词音标"
      >
        <template v-if="loading">
          <view v-for="item in 2" :key="item" class="ctxa-practice-header__skeleton h-[12px] w-[92px] flex-none overflow-hidden rounded-ctxa-sm bg-ctxa-surface-strong" aria-hidden="true" />
        </template>
        <view v-for="option in loading ? [] : pronunciations" :key="option.accent" class="inline-flex flex-none items-center gap-[3px]">
          <text v-if="pronunciations.length > 1" class="text-[11.5px] text-ctxa-accent-strong font-700">
            {{ option.label }}
          </text>
          <text class="[font-family:var(--ctxa-font-phonetic)] text-[11.5px] text-ctxa-ink-secondary tracking-[-0.02em]">
            {{ option.phonetic }}
          </text>
          <CtxaAudioPlay
            v-if="option.audioAssetId"
            :label="`播放${option.accent === 'uk' ? '英式' : '美式'}发音`"
            :status="audioStatus(option.audioAssetId)"
            @play="option.audioAssetId && emit('play', option.audioAssetId)"
          />
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.ctxa-practice-header__bar {
  transform: translateX(-50%);
}

/* scoped: an arbitrary font-family utility beside the inline font size broke the H5 build. */
.ctxa-practice-header__word {
  font-family: var(--ctxa-font-word);
  transform-origin: 0 50%;
  will-change: transform;
}

/* scoped: same font as the word, for the same H5 build reason. */
.ctxa-practice-header__probe {
  font-family: var(--ctxa-font-word);
}

.ctxa-practice-header__skeleton {
  background-image: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  background-repeat: no-repeat;
  background-size: 180px 100%;
  animation: ctxa-practice-header-shimmer 1.4s ease-in-out infinite;
}

@keyframes ctxa-practice-header-shimmer {
  from { background-position: -180px 0; }
  to { background-position: calc(100% + 180px) 0; }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-practice-header__skeleton {
    animation: none;
  }
}

.ctxa-practice-header__actions {
  transform-origin: 50% 50%;
  will-change: transform, opacity;
}

.ctxa-practice-header__back {
  transition: transform 180ms var(--ctxa-ease);
}

.ctxa-practice-header__back:active {
  transform: scale(0.94);
}

/* The same tint-only fallback and masked blur as the app header. */
.ctxa-practice-header__surface::before {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: calc(100% + var(--ctxa-header-fade-space));
  background: linear-gradient(180deg, var(--ctxa-header-surface) 45%, transparent 100%);
  content: '';
  opacity: 0;
  transition: opacity 180ms ease;
}

@supports ((-webkit-mask-image: linear-gradient(#000, transparent)) or (mask-image: linear-gradient(#000, transparent))) {
  .ctxa-practice-header__surface::before {
    background: var(--ctxa-header-surface);
    -webkit-backdrop-filter: blur(var(--ctxa-header-blur));
    backdrop-filter: blur(var(--ctxa-header-blur));
    -webkit-mask-image: var(--ctxa-header-fade-mask);
    mask-image: var(--ctxa-header-fade-mask);
  }
}

.ctxa-practice-header__surface--scrolled::before {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-practice-header__surface::before,
  .ctxa-practice-header__back {
    transition: none;
  }
}
</style>
