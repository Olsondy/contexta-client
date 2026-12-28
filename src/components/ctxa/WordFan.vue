<script setup lang="ts">
import type { WordFrequencyLevel } from '@/domain/learning-content'
import { computed, getCurrentInstance, onUnmounted, ref, watch } from 'vue'

export interface WordFanCard {
  key: string
  word: string
  saved: boolean
  priority: WordFrequencyLevel | null
  /**
   * The closing card of a trial-only paid wordbook (Client ADR 0043): it stands for the words after
   * the trial and leads to the page that grants access instead of opening a word.
   */
  unlock?: { remainingWordCount: number, trialWordCount: number, action: string }
}

export interface WordFanFrame {
  /** Centre of the card on screen, before rotation. */
  centerX: number
  centerY: number
  width: number
  height: number
  rotate: number
}

interface Pose {
  x: number
  y: number
  r: number
  s: number
}

// WeChat wraps a component in a host node with no size; without it the root cannot fill its parent.
defineOptions({ options: { virtualHost: true } })

const props = defineProps<{
  cards: WordFanCard[]
  /** Size of the fan area, known by the page; the fan never has to measure itself. */
  width: number
  height: number
  /**
   * Changes whenever another group is shown; the change plays the deal animation. Empty while the
   * words are unknown: the fan then holds four blank cards, and the words are printed on those cards.
   */
  groupKey: string
  /** 1: the new group follows (swipe left), -1: it precedes. */
  direction: 1 | -1
  /** The card currently opened as a page stays invisible in the fan. */
  openedIndex?: number | null
  /** Change groups without the deal animation (e.g. behind an opened word). */
  instant?: boolean
  /**
   * Smaller fan while the progress drawer is up (ADR 0042): cards scale down and the middle pair closes in
   * with them. The outer pair moves in only as far as it must to keep covering a quarter of its
   * neighbour, so the fan stays joined at any scale and still reaches towards the screen edges.
   */
  compactScale?: number | null
  reducedMotion?: boolean
  /** The waiting fan has been hidden by the page: no light runs over cards nobody sees. */
  still?: boolean
}>()

const emit = defineEmits<{
  swipe: [direction: 1 | -1]
  open: [index: number]
}>()

// Client ADR 0042: gather → fly off as one pile → the new pile slides in → it springs open.
const EASE_GATHER = 'cubic-bezier(0.4, 0, 0.2, 1)'
const EASE_FLY = 'cubic-bezier(0.5, 0, 0.9, 0.4)'
const EASE_IN = 'cubic-bezier(0.2, 0.8, 0.3, 1)'
const EASE_SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
const CARD_MAX_HEIGHT = 344
const CARD_RATIO = 0.68
const OFF_SCREEN = 440
const EASE_SETTLE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const BLANK_CARDS: WordFanCard[] = Array.from({ length: 4 }, (_, index) => ({ key: `blank-${index}`, word: '', saved: false, priority: null }))
const BLANK_WIDTHS = ['46%', '56%', '44%', '52%']

const instance = getCurrentInstance()
const size = computed(() => ({ width: props.width, height: props.height }))
const waiting = computed(() => !props.groupKey)
const shown = ref<WordFanCard[]>(waiting.value ? BLANK_CARDS : props.cards)
// Set while the cards on screen are the ones that waited: which blank card the first word took. They keep
// that identity until the next deal, so printing the words never replaces or moves a card.
const blankOffset = ref<number | null>(waiting.value ? 0 : null)
const poses = ref<Pose[]>([])
const transitions = ref<string[]>([])
const fading = ref(false)
// Set from the gather until the new pile has arrived; the cards already answer while they spring open.
const busy = ref(false)
const timers = new Set<ReturnType<typeof setTimeout>>()

function later(fn: () => void, ms: number) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    fn()
  }, ms)
  timers.add(timer)
}

let settleTimer: ReturnType<typeof setTimeout> | undefined
/** Drops the transitions once the cards rest; a newer movement replaces the pending one. */
function settle(ms: number) {
  clearTimeout(settleTimer)
  settleTimer = setTimeout(() => {
    if (!busy.value)
      transitions.value = []
  }, ms)
}

function cardSize() {
  const height = Math.max(160, Math.min(size.value.height - 18, CARD_MAX_HEIGHT))
  return { height, width: Math.round(height * CARD_RATIO) }
}

// Two cards share the middle so both words read; the outer ones peek from the screen edges.
function baseSlots(count: number): { poses: Pose[], z: number[] } {
  const { width, height } = cardSize()
  const k = width / 223
  const base = size.value.height - height - 10
  const at = (x: number, y: number, r: number): Pose => ({ x: x * k, y: base + y, r, s: 1 })
  if (count >= 4)
    return { poses: [at(-188, 20, -9), at(-66, 4, -3), at(66, 0, 3), at(188, 18, 9)], z: [1, 3, 4, 2] }
  if (count === 3)
    return { poses: [at(-82, 6, -4), at(72, 0, 3), at(196, 18, 9)], z: [2, 3, 1] }
  if (count === 2)
    return { poses: [at(-66, 4, -3), at(66, 0, 3)], z: [1, 2] }
  return { poses: [at(0, 0, -1.5)], z: [1] }
}

function slotsFor(count: number): { poses: Pose[], z: number[] } {
  const slots = baseSlots(count)
  const scale = props.compactScale
  if (!scale)
    return slots
  // The neighbour each outer card overlaps; inner cards have none.
  const neighbour = (index: number) => (count >= 4 ? (index === 0 ? 1 : index === 3 ? 2 : -1) : count === 3 && index === 2 ? 1 : -1)
  const { width } = cardSize()
  return {
    z: slots.z,
    poses: slots.poses.map((pose, index) => {
      const inner = neighbour(index)
      if (inner < 0)
        return { ...pose, x: pose.x * scale, s: scale }
      const reach = Math.abs(slots.poses[inner].x) * scale + width * scale * 0.75
      return { ...pose, x: Math.sign(pose.x) * Math.min(Math.abs(pose.x), reach), s: scale }
    }),
  }
}

function pileOf(count: number, index: number, x = 0): Pose {
  const mid = (count - 1) / 2
  const top = Math.min(...slotsFor(count).poses.map(pose => pose.y)) + 6
  return { x: x + (index - mid) * 4, y: top + Math.abs(index - mid) * 2, r: (index - mid) * 2.2, s: props.compactScale || 1 }
}

function rest(transition = '') {
  const { poses: slots } = slotsFor(shown.value.length)
  poses.value = slots
  transitions.value = slots.map(() => transition)
}

// The card a closed page just folded back onto: shown at once, the page card fades off it.
const revealed = ref<number | null>(null)
watch(() => props.openedIndex, (index, previous) => {
  const closed = index === null || index === undefined
  if (!closed || previous === null || previous === undefined)
    return
  revealed.value = previous
  later(() => revealed.value = null, 120)
})

function cardStyle(index: number) {
  const pose = poses.value[index]
  const { width, height } = cardSize()
  const { z } = slotsFor(shown.value.length)
  const opened = props.openedIndex === index
  return {
    'width': `${width}px`,
    'height': `${height}px`,
    'margin-left': `${-width / 2}px`,
    'z-index': z[index] ?? index + 1,
    'opacity': fading.value || opened || isLeaving(shown.value[index]) ? 0 : 1,
    'transition': revealed.value === index ? 'none' : transitions.value[index] || 'opacity 220ms ease',
    'transform': pose ? `translate3d(${pose.x}px, ${pose.y}px, 0) rotate(${pose.r}deg) scale(${pose.s})` : 'none',
  }
}

function wordStyle(word: string) {
  const k = cardSize().width / 223
  const scale = word.length >= 16 ? 0.66 : word.length >= 12 ? 0.78 : word.length >= 9 ? 0.9 : 1
  return { 'font-size': `${Math.round(30 * k * scale)}px` }
}

function cardKey(card: WordFanCard, index: number) {
  return blankOffset.value === null ? card.key : `blank-${index + blankOffset.value}`
}

/** A blank card with no word to take: it fades out while the others close the gap. */
function isLeaving(card: WordFanCard) {
  return !waiting.value && !card.word && !card.unlock
}

function hold() {
  timers.forEach(clearTimeout)
  timers.clear()
  busy.value = false
  fading.value = false
}

function showBlanks() {
  hold()
  blankOffset.value = 0
  shown.value = BLANK_CARDS
  rest()
}

function printWords(next: WordFanCard[]) {
  if (next.length >= BLANK_CARDS.length || props.reducedMotion) {
    shown.value = next
    rest()
    return
  }
  // The last group can be short: the words take the front cards, and the ones left over fade away.
  const offset = 1
  busy.value = true
  shown.value = BLANK_CARDS.map((blank, index) => next[index - offset] ?? blank)
  const target = slotsFor(next.length).poses
  poses.value = slotsFor(BLANK_CARDS.length).poses.map((pose, index) => target[index - offset] ?? pose)
  transitions.value = BLANK_CARDS.map(() => `transform 260ms ${EASE_SETTLE}, opacity 200ms ease`)
  later(() => {
    blankOffset.value = offset
    shown.value = props.cards
    rest()
    busy.value = false
  }, 280)
}

function deal(next: WordFanCard[], direction: 1 | -1) {
  timers.forEach(clearTimeout)
  timers.clear()
  busy.value = true
  if (props.reducedMotion || !size.value.height) {
    fading.value = true
    later(() => {
      blankOffset.value = null
      shown.value = next
      rest()
      later(() => {
        fading.value = false
        busy.value = false
      }, 32)
    }, props.reducedMotion ? 180 : 0)
    return
  }
  const count = shown.value.length
  const mid = (count - 1) / 2
  const out = -direction // swiping left (next) sends the pile off to the left
  // 1. gather into the middle
  poses.value = shown.value.map((_, index) => pileOf(count, index))
  transitions.value = shown.value.map((_, index) => `transform 150ms ${EASE_GATHER} ${Math.abs(index - mid) * 10}ms, opacity 220ms ease`)
  // 2. the pile leaves in one piece, top cards a hair ahead
  later(() => {
    poses.value = shown.value.map((_, index) => ({ ...pileOf(count, index, out * OFF_SCREEN), r: out * 16 + (index - mid) * 3, y: pileOf(count, index).y - 24 }))
    transitions.value = shown.value.map((_, index) => `transform 190ms ${EASE_FLY} ${(count - 1 - index) * 10}ms, opacity 220ms ease`)
  }, 165)
  // 3. the new pile waits beyond the other edge, then slides in
  later(() => {
    blankOffset.value = null
    shown.value = next
    const total = next.length
    poses.value = next.map((_, index) => ({ ...pileOf(total, index, -out * OFF_SCREEN), r: -out * 14 }))
    transitions.value = next.map(() => 'none')
    later(() => {
      poses.value = next.map((_, index) => pileOf(total, index))
      transitions.value = next.map(() => `transform 200ms ${EASE_IN}, opacity 220ms ease`)
      // 4. it springs open into the fan, the middle pair first
      later(() => {
        const totalMid = (total - 1) / 2
        poses.value = slotsFor(total).poses
        transitions.value = next.map((_, index) => `transform 420ms ${EASE_SPRING} ${Math.abs(index - totalMid) * 30}ms, opacity 220ms ease`)
        busy.value = false
        settle(480)
      }, 200)
    }, 34)
  }, 385)
}

watch(() => props.groupKey, (key, previous) => {
  if (key === previous)
    return
  if (!key) {
    showBlanks()
    return
  }
  if (!previous) {
    hold()
    printWords(props.cards)
    return
  }
  if (!shown.value.length || props.instant) {
    hold()
    blankOffset.value = null
    shown.value = props.cards
    rest()
    return
  }
  deal(props.cards, props.direction)
})

// Saved or priority changes inside the same group update in place.
watch(() => props.cards, (cards) => {
  if (!busy.value && cards.length === shown.value.length && cards.every((card, index) => card.key === shown.value[index]?.key))
    shown.value = cards
}, { deep: true })

watch(size, () => {
  if (!busy.value)
    rest()
}, { immediate: true })

// Entering or leaving the compact fan moves the cards with the drawer (320ms, like CtxaBottomSheet).
watch(() => props.compactScale, () => {
  if (busy.value)
    return
  const transition = props.reducedMotion ? '' : 'transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 220ms ease'
  rest(transition)
  settle(360)
})

/** Where a card sits on screen, for opening it in place. */
function cardFrame(index: number): Promise<WordFanFrame | null> {
  return new Promise((resolve) => {
    uni.createSelectorQuery()
      .in(instance?.proxy)
      .select('.ctxa-word-fan')
      .boundingClientRect((rect) => {
        const box = rect as { left?: number, top?: number, width?: number } | null
        const pose = poses.value[index]
        if (!box || box.left === undefined || box.top === undefined || !box.width || !pose) {
          resolve(null)
          return
        }
        const { width, height } = cardSize()
        resolve({
          centerX: box.left + box.width / 2 + pose.x,
          centerY: box.top + pose.y + height / 2,
          width: width * pose.s,
          height: height * pose.s,
          rotate: pose.r,
        })
      })
      .exec()
  })
}

function onSwipe({ direction }: { direction: 1 | -1 }) {
  if (!busy.value && !waiting.value)
    emit('swipe', direction)
}

function onCardTap(index: number) {
  if (!busy.value && !waiting.value)
    emit('open', index)
}

defineExpose({ cardFrame, onSwipe })

onUnmounted(() => {
  clearTimeout(settleTimer)
  timers.forEach(clearTimeout)
  timers.clear()
})
</script>

<script module="fanDrag" lang="wxs">
/* eslint-disable no-var, vars-on-top, prefer-template, object-shorthand -- WXS requires ES5 declarations, strings and object properties. */
// The whole fan follows a horizontal drag on the view layer; only the decision crosses into Vue.
var COMMIT_DISTANCE = 72
var FLICK_DISTANCE = 30
var FLICK_MS = 260
var AXIS_LOCK = 10

function track(owner) {
  return owner.selectComponent('.ctxa-word-fan__track')
}

function touchstart(event, owner) {
  var touch = event.touches[0]
  var state = owner.getState()
  state.fan = {
    x: touch.pageX,
    y: touch.pageY,
    time: event.timeStamp,
    axis: '',
    dx: 0,
    disabled: event.currentTarget.dataset.disabled === true || event.currentTarget.dataset.disabled === 'true',
  }
}

function touchmove(event, owner) {
  var state = owner.getState().fan
  if (!state || state.disabled)
    return
  var touch = event.touches[0]
  var dx = touch.pageX - state.x
  var dy = touch.pageY - state.y
  if (!state.axis) {
    if (Math.sqrt(dx * dx + dy * dy) < AXIS_LOCK)
      return
    state.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'
  }
  if (state.axis !== 'x')
    return
  state.dx = dx
  var node = track(owner)
  if (node)
    node.setStyle({ transition: 'none', transform: 'translate3d(' + dx + 'px, 0, 0)' })
  return false
}

function touchend(event, owner) {
  var state = owner.getState().fan
  if (!state || state.axis !== 'x')
    return
  var node = track(owner)
  if (node)
    node.setStyle({ transition: 'transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)', transform: 'translate3d(0, 0, 0)' })
  var fast = Math.abs(state.dx) > FLICK_DISTANCE && event.timeStamp - state.time < FLICK_MS
  if (Math.abs(state.dx) >= COMMIT_DISTANCE || fast)
    owner.callMethod('onSwipe', { direction: state.dx < 0 ? 1 : -1 })
  state.axis = ''
  return false
}

function touchcancel(event, owner) {
  var node = track(owner)
  if (node)
    node.setStyle({ transition: 'transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)', transform: 'translate3d(0, 0, 0)' })
  var state = owner.getState().fan
  if (state)
    state.axis = ''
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
  <view
    class="ctxa-word-fan absolute bottom-0 left-0 right-0 top-0"
    :data-disabled="busy || waiting"
    @touchstart="fanDrag.touchstart"
    @touchmove="fanDrag.touchmove"
    @touchend="fanDrag.touchend"
    @touchcancel="fanDrag.touchcancel"
  >
    <view class="ctxa-word-fan__track absolute bottom-0 left-0 right-0 top-0">
      <view
        v-for="(card, index) in shown"
        :key="cardKey(card, index)"
        class="ctxa-word-fan__card absolute left-[50%] top-0 box-border overflow-hidden border border-ctxa-line rounded-ctxa-md border-solid bg-ctxa-surface shadow-ctxa-card"
        :class="{ 'ctxa-word-fan__card--unlock': card.unlock }"
        :style="cardStyle(index)"
        :role="card.word || card.unlock ? 'button' : undefined"
        :aria-hidden="card.word || card.unlock ? undefined : 'true'"
        :aria-label="!card.word && !card.unlock ? undefined : card.unlock ? `还有 ${card.unlock.remainingWordCount} 个词需要词本权益，${card.unlock.action}` : `${card.word}，轻触展开`"
        @tap="onCardTap(index)"
      >
        <view
          v-if="blankOffset !== null"
          class="ctxa-word-fan__blank pointer-events-none absolute bottom-0 left-0 right-0 top-0 flex items-center justify-center"
          :class="{ 'ctxa-word-fan__blank--printed': !waiting }"
          aria-hidden="true"
        >
          <view class="relative h-[18px] overflow-hidden rounded-[6px] bg-ctxa-surface-strong" :style="{ width: BLANK_WIDTHS[index + blankOffset] }">
            <!-- Only the two front cards catch the light, and not before 400ms: a quick load never shows it. -->
            <view
              v-if="waiting && !still && (index === 1 || index === 2)"
              class="ctxa-word-fan__sweep absolute bottom-0 left-0 right-0 top-0"
              :class="{ 'ctxa-word-fan__sweep--late': index === 2 }"
            />
          </view>
        </view>
        <view
          v-if="card.unlock"
          class="absolute bottom-0 left-0 right-0 top-0 flex flex-col items-center justify-center gap-[10px] px-[20px] text-center"
          :class="{ 'ctxa-content-reveal': blankOffset !== null }"
        >
          <view class="h-[48px] w-[48px] flex items-center justify-center border border-ctxa-line rounded-[15px] border-solid" aria-hidden="true">
            <view class="i-ph-lock-simple h-[24px] w-[24px] text-ctxa-accent" />
          </view>
          <text class="text-[19px] text-ctxa-ink font-700 leading-[1.4]">
            还有 {{ card.unlock.remainingWordCount }} 个词
          </text>
          <text class="text-[13px] text-ctxa-ink-secondary leading-[1.55]">
            试学的 {{ card.unlock.trialWordCount }} 个词之后，需要词本权益才能学习
          </text>
          <text class="mt-[6px] text-[14px] text-ctxa-accent-strong font-700">
            {{ card.unlock.action }} ›
          </text>
        </view>
        <template v-else-if="card.word">
          <!-- Saved state reads at a glance: outline heart when not saved, filled when saved (not colour alone). -->
          <view
            class="absolute left-[12px] top-[12px] h-[16px] w-[16px]"
            :class="[card.saved ? 'i-ph-heart-fill' : 'i-ph-heart', { 'ctxa-content-reveal': blankOffset !== null }]"
            :style="{ color: card.saved ? 'var(--ctxa-favourite)' : 'var(--ctxa-ink-tertiary)' }"
            :aria-label="card.saved ? '已收藏' : '未收藏'"
          />
          <view
            v-if="card.priority"
            class="ctxa-word-fan__bars absolute right-[14px] top-[14px] flex items-end gap-[3px]"
            :class="[`ctxa-word-fan__bars--${card.priority}`, { 'ctxa-content-reveal': blankOffset !== null }]"
            aria-hidden="true"
          >
            <view
              v-for="segment in 3"
              :key="segment"
              class="ctxa-word-fan__bar h-[10px] w-[4px] rounded-[2px] bg-ctxa-line-strong"
              :class="{ 'ctxa-word-fan__bar--on': segment <= (card.priority === 'high' ? 3 : card.priority === 'medium' ? 2 : 1) }"
            />
          </view>
          <view class="absolute bottom-0 left-0 right-0 top-0 flex items-center justify-center px-[12px]" :class="{ 'ctxa-content-reveal': blankOffset !== null }">
            <text
              class="ctxa-type-word max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-ctxa-ink"
              :style="wordStyle(card.word)"
            >
              {{ card.word }}
            </text>
          </view>
        </template>
      </view>
    </view>
  </view>
</template>

<style scoped>
.ctxa-word-fan__card {
  transform-origin: 50% 50%;
  /* Tilted cards with a 1px border alias on WeChat devices; a composited layer plus a transparent
     outline make WebKit antialias the edges. */
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
  outline: 1px solid transparent;
  -webkit-tap-highlight-color: transparent;
}

.ctxa-word-fan__blank {
  transition: opacity 120ms ease;
}

.ctxa-word-fan__blank--printed {
  opacity: 0;
}

.ctxa-word-fan__sweep {
  background-image: linear-gradient(90deg, transparent, var(--ctxa-shimmer), transparent);
  transform: translateX(-100%);
  animation: ctxa-word-fan-sweep 1.4s ease-in-out 400ms infinite;
}

.ctxa-word-fan__sweep--late {
  animation-delay: 520ms;
}

@keyframes ctxa-word-fan-sweep {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-word-fan__blank {
    transition: none;
  }

  .ctxa-word-fan__sweep {
    animation: none;
  }
}

.ctxa-word-fan__card--unlock {
  border-color: var(--ctxa-accent);
}

.ctxa-word-fan__bars--low .ctxa-word-fan__bar--on {
  background: var(--ctxa-ink-tertiary);
}

.ctxa-word-fan__bars--medium .ctxa-word-fan__bar--on {
  background: var(--ctxa-accent);
}

.ctxa-word-fan__bars--high .ctxa-word-fan__bar--on {
  background: var(--ctxa-accent-strong);
}
</style>
