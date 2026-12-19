<script setup lang="ts">
import type { WordbookDetail, WordbookWordList, WordbookWordTile } from '@/domain/wordbook-detail'
import { getCurrentInstance, nextTick } from 'vue'
import { useNativeTabBarOverlay } from '@/composables/useNativeTabBar'
import { WORDBOOK_UNLOCK_ACTION } from '@/services/wordbook-unlock'
import { usePreferenceStore } from '@/stores/preferences'
import CtxaButton from './Button.vue'

// 词本详情 (#98): one full-screen layer under the WeChat capsule. The Profile cover flies up into the
// upper card, the lower card then rises over its bottom edge, and scrolling the lower card shrinks the
// upper card into the compact bar thumbnail. The upper card, the bar and the close icon are moved by the
// `wbd` WXS module only, so view-layer styles never fight Vue styles on the same node.

export interface WordbookDetailSource {
  /** The Profile cover on screen, in window coordinates. */
  left: number
  top: number
  width: number
  height: number
}

const props = defineProps<{
  open: boolean
  title: string
  /** The wordbook's English name; the collapsed bar shows it under the Chinese name, like the home title. */
  englishTitle?: string
  /** The confirmed learning purpose and the wordbook's content theme, one line above the description (ADR 0045). */
  purpose?: string
  theme?: string
  description?: string
  coverUrl: string | null
  detail: WordbookDetail
  /** Where the cover flies from and back to; without it the detail simply appears. */
  source: WordbookDetailSource | null
  /** The wordbook's words (#134); the list is left out until they are loaded. */
  words?: WordbookWordList | null
}>()

const emit = defineEmits<{
  close: []
  /** The cover is about to land; the Profile cover shows again underneath it. */
  landing: []
  /** Fully gone. */
  closed: []
  /** The trial access card asked for the page that grants access. */
  unlock: []
  /** A word tile was tapped; a locked one asks for access, any other opens the word. */
  word: [tile: WordbookWordTile]
}>()

const OPEN_MS = 600
const CARD_DELAY_MS = 520
const CLOSE_MS = 520
/** When the Profile cover reappears under the landing card, which then fades away over it. */
const LANDING_MS = 360
const FILL_DELAY_MS = CARD_DELAY_MS + 420
const FADE_MS = 200
const OVERLAP = 28
const BAR_HEIGHT = 104
const INSET = 16
/** Tiles rendered per batch, so a wordbook of hundreds of words never sets them all at once. */
const WORD_BATCH = 40
/** Space kept above the located word: the compact bar plus a little air. */
const LOCATE_OFFSET = BAR_HEIGHT + 48

let motionAllowed = true
// #ifdef H5
motionAllowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
// #endif

const preferences = usePreferenceStore()
const themeClass = computed(() => `ctxa-theme-${preferences.resolvedTheme.value}`)

let windowWidth = 375
let windowHeight = 667
let surfaceTop = 56
try {
  const info = uni.getWindowInfo()
  windowWidth = info.windowWidth
  windowHeight = info.windowHeight
}
catch {}
// #ifdef MP-WEIXIN
try {
  surfaceTop = Math.round(wx.getMenuButtonBoundingClientRect().bottom + 12)
}
catch {}
// #endif

// The upper card takes 40% of the window, kept within 260–340 (820 → 328, 667 → 267).
const heroHeight = Math.round(Math.min(340, Math.max(260, windowHeight * 0.4)))
const geometry = {
  left: INSET,
  width: windowWidth - INSET * 2,
  heroHeight,
  overlap: OVERLAP,
  barHeight: BAR_HEIGHT,
  thumbLeft: 20,
  thumbTop: (BAR_HEIGHT - 80) / 2,
  thumbWidth: 64,
  thumbHeight: 80,
  reduce: !motionAllowed,
}

const visible = ref(false)
const scrimOn = ref(false)
const cardIn = ref(false)
const cardOut = ref(false)
const chromeIn = ref(false)
const openKey = ref(0)
const motion = ref<{ phase: 'idle' | 'open' | 'close', seq: number, geo: typeof geometry, src: { x: number, y: number, w: number, h: number } | null }>({ phase: 'idle', seq: 0, geo: geometry, src: null })
const coverFailed = ref(false)
const filled = ref(false)
const { displayed, countTo } = useCountUp({ motionAllowed })
const timers = new Set<ReturnType<typeof setTimeout>>()
const instance = getCurrentInstance()
const shownWords = ref(WORD_BATCH)
const scrollTarget = ref(0)

useNativeTabBarOverlay(() => visible.value)

const barWidth = computed(() => (filled.value ? `${Math.min(1, props.detail.ratio) * 100}%` : '0%'))
const showCover = computed(() => Boolean(props.coverUrl) && !coverFailed.value)
// Client ADR 0045: purpose and theme as one plain line, written like the picker's line under the cover.
const scope = computed(() => [props.purpose, props.theme].filter(Boolean).join(' · '))
const barEnglishTitle = computed(() => {
  const english = props.englishTitle?.trim()
  return english && english !== props.title ? english : ''
})
// Sections keep their headings; only the tiles past the current batch are held back.
const visibleSections = computed(() => {
  let budget = shownWords.value
  return (props.words?.sections ?? []).flatMap((section) => {
    if (budget <= 0)
      return []
    const words = section.words.slice(0, budget)
    budget -= words.length
    return [{ ...section, words }]
  })
})

function showMoreWords() {
  if (props.words && shownWords.value < props.words.total)
    shownWords.value += WORD_BATCH
}

function tileLabel(tile: WordbookWordTile): string {
  const state = tile.locked
    ? '需要词本权益'
    : tile.done ? '已学完' : tile.progress ? `已做 ${tile.progress} 题` : tile.current ? '下一个要学' : '未开始'
  return `${tile.word}，${tile.phonetic}，${state}`
}

/** Brings the next word to learn into view, below the compact bar. */
async function locateCurrent() {
  const words = props.words
  if (!words?.currentKey)
    return
  const index = words.sections.flatMap(section => section.words).findIndex(tile => tile.key === words.currentKey)
  if (index >= shownWords.value)
    shownWords.value = Math.ceil((index + 1) / WORD_BATCH) * WORD_BATCH
  await nextTick()
  uni.createSelectorQuery()
    .in(instance?.proxy)
    .select('.ctxa-wbd__scroller')
    .fields({ rect: true, scrollOffset: true }, () => {})
    .select('.ctxa-wbd__tile--current')
    .boundingClientRect(() => {})
    .exec(async (results) => {
      const [scroller, tile] = (results ?? []) as Array<{ top?: number, scrollTop?: number } | null>
      if (!scroller || !tile || typeof tile.top !== 'number')
        return
      const from = scroller.scrollTop ?? 0
      // Start from where the card is now, so the same target still scrolls after a manual scroll.
      scrollTarget.value = from
      await nextTick()
      scrollTarget.value = Math.max(0, from + tile.top - (scroller.top ?? 0) - LOCATE_OFFSET)
    })
}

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

function sourceRect() {
  const source = props.source
  return source ? { x: source.left, y: source.top - surfaceTop, w: source.width, h: source.height } : null
}

function playOpen() {
  clearTimers()
  openKey.value++
  shownWords.value = WORD_BATCH
  scrollTarget.value = 0
  filled.value = false
  countTo(0)
  cardOut.value = false
  visible.value = true
  motion.value = { phase: 'open', seq: motion.value.seq + 1, geo: geometry, src: motionAllowed ? sourceRect() : null }
  if (!motionAllowed) {
    scrimOn.value = true
    cardIn.value = true
    chromeIn.value = true
    later(() => {
      filled.value = true
      countTo(props.detail.completed)
    }, FADE_MS)
    return
  }
  // Let the hidden layer paint once before the scrim starts fading in.
  later(() => scrimOn.value = true, 16)
  later(() => cardIn.value = true, CARD_DELAY_MS)
  later(() => chromeIn.value = true, OPEN_MS)
  later(() => {
    filled.value = true
    countTo(props.detail.completed, 0)
  }, FILL_DELAY_MS)
}

function playClose() {
  clearTimers()
  motion.value = { phase: 'close', seq: motion.value.seq + 1, geo: geometry, src: motionAllowed ? sourceRect() : null }
  scrimOn.value = false
  chromeIn.value = false
  cardIn.value = false
  cardOut.value = motionAllowed
  later(() => emit('landing'), motionAllowed ? LANDING_MS : FADE_MS)
  later(() => {
    visible.value = false
    cardOut.value = false
    emit('closed')
  }, motionAllowed ? CLOSE_MS : FADE_MS)
}

watch(() => props.open, (open) => {
  if (open)
    playOpen()
  else if (visible.value)
    playClose()
})
watch(() => props.coverUrl, () => coverFailed.value = false)
onUnmounted(clearTimers)
</script>

<script module="wbd" lang="wxs">
/* eslint-disable no-var, vars-on-top, prefer-template, object-shorthand -- WXS requires ES5 declarations, strings and object properties. */
var EASE_OPEN = 'cubic-bezier(0.32, 0.72, 0, 1)'
var EASE_CLOSE = 'cubic-bezier(0.4, 0, 0.2, 1)'

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value))
}

function ramp(p, from, to) {
  return clamp((p - from) / (to - from), 0, 1)
}

function nodes(owner) {
  return {
    hero: owner.selectComponent('.ctxa-wbd__hero'),
    shade: owner.selectComponent('.ctxa-wbd__shade'),
    barBg: owner.selectComponent('.ctxa-wbd__bar-bg'),
    barEdge: owner.selectComponent('.ctxa-wbd__bar-edge'),
    barThumb: owner.selectComponent('.ctxa-wbd__bar-thumb'),
    barTitle: owner.selectComponent('.ctxa-wbd__bar-title'),
    close: owner.selectComponent('.ctxa-wbd__close-icon'),
    content: owner.selectComponent('.ctxa-wbd__content'),
  }
}

// The upper card keeps its layout width; a box (x, y, w, h, radius) on screen is reached with one
// scale, while its height reveals more of the top-anchored cover as the frame turns portrait.
// At the Profile end (book set) the card takes the corners of the Profile cover, 2px at the spine and
// 6px at the fore edge, and drops its shadow, so the two match where one hands over to the other.
function heroPose(geo, x, y, w, h, radius, ms, easing, book) {
  var scale = w / geo.width
  var timing = ' ' + ms + 'ms ' + easing
  var transition = 'none'
  if (ms)
    transition = 'transform' + timing + ', height' + timing + ', border-radius' + timing + ', box-shadow' + timing
  var pose = {
    'transition': transition,
    'transform': 'translate3d(' + (x - geo.left) + 'px, ' + y + 'px, 0) scale(' + scale + ')',
    'height': (h / scale) + 'px',
    'border-radius': (radius / scale) + 'px',
  }
  if (book) {
    pose['border-radius'] = (2 / scale) + 'px ' + (6 / scale) + 'px ' + (6 / scale) + 'px ' + (2 / scale) + 'px'
    pose['box-shadow'] = '0 18px 44px rgba(8, 10, 8, 0)'
  }
  return pose
}

function restPose(geo, ms, easing) {
  return heroPose(geo, geo.left, 0, geo.width, geo.heroHeight, 20, ms, easing)
}

function fade(node, opacity, ms) {
  if (node)
    node.setStyle({ transition: ms ? 'opacity ' + ms + 'ms ease' : 'none', opacity: opacity })
}

function chrome(n, p, st, geo, collapse) {
  fade(n.shade, 1 - ramp(p, 0.5, 0.9), 0)
  fade(n.barBg, ramp(p, 0.96, 1), 0)
  fade(n.barEdge, clamp((st - collapse) / 32, 0, 1), 0)
  fade(n.barThumb, geo.reduce ? ramp(p, 0.75, 1) : (p >= 1 ? 1 : 0), 0)
  fade(n.barTitle, ramp(p, 0.88, 1), 0)
  if (n.content)
    n.content.setStyle({ 'box-shadow': p >= 1 ? 'none' : '0 -16px 42px rgba(8, 10, 8, 0.34)' })
  if (n.close) {
    n.close.setStyle(p > 0.85
      ? { 'background-color': 'var(--ctxa-surface-muted)', 'color': 'var(--ctxa-ink)' }
      : { 'background-color': 'rgba(10, 8, 24, 0.32)', 'color': '#ffffff' })
  }
}

// Linear in scroll: the upper card shrinks exactly as fast as the lower card rises, so its bottom
// edge stays tucked under it and no empty band opens. It lands on the bar thumbnail at p = 1.
function collapse(owner, geo, st) {
  var n = nodes(owner)
  var distance = Math.max(1, geo.heroHeight - geo.overlap - geo.barHeight)
  var p = clamp(st / distance, 0, 1)
  if (n.hero) {
    if (geo.reduce) {
      n.hero.setStyle({ opacity: 1 - ramp(p, 0.6, 1) })
    }
    else if (st < 0) {
      var k = 1 + (-st) / 600
      var stretched = heroPose(geo, geo.left - (k - 1) * geo.width / 2, 0, geo.width * k, geo.heroHeight * k, 20, 0, '')
      stretched.opacity = 1
      n.hero.setStyle(stretched)
    }
    else {
      var pose = heroPose(
        geo,
        geo.left + (geo.thumbLeft - geo.left) * p,
        geo.thumbTop * p,
        geo.width + (geo.thumbWidth - geo.width) * p,
        geo.heroHeight + (geo.thumbHeight - geo.heroHeight) * p,
        20 - 10 * p,
        0,
        '',
      )
      // Hand off to the bar thumbnail only once it has landed.
      pose.opacity = p >= 1 ? 0 : 1
      n.hero.setStyle(pose)
    }
  }
  chrome(n, p, st, geo, distance)
}

function move(motion, previous, owner) {
  if (!motion || !motion.geo)
    return
  var state = owner.getState()
  var geo = motion.geo
  state.geo = geo
  state.phase = motion.phase
  var n = nodes(owner)
  if (!n.hero)
    return
  if (motion.phase === 'open') {
    chrome(n, 0, 0, geo, 1)
    var src = motion.src
    if (geo.reduce || !src) {
      var still = restPose(geo, 0, '')
      still.opacity = 1
      n.hero.setStyle(still)
      return
    }
    // Take off from the Profile cover, then grow into the upper card on the next frame.
    var start = heroPose(geo, src.x, src.y, src.w, src.h, 0, 0, '', true)
    start.opacity = 1
    n.hero.setStyle(start)
    var land = function () {
      var rest = restPose(geo, 600, EASE_OPEN)
      rest.opacity = 1
      n.hero.setStyle(rest)
    }
    if (owner.requestAnimationFrame)
      owner.requestAnimationFrame(land)
    else
      land()
    return
  }
  if (motion.phase === 'close') {
    fade(n.barThumb, 0, 0)
    fade(n.barTitle, 0, 260)
    fade(n.barBg, 0, 260)
    fade(n.barEdge, 0, 260)
    if (geo.reduce || !motion.src)
      return
    // The Profile cover is back underneath from 360ms (landing); the card fades off it in the last
    // stretch, so only the printed title fades and the artwork, top aligned in both, stays put.
    var back = heroPose(geo, motion.src.x, motion.src.y, motion.src.w, motion.src.h, 0, 500, EASE_CLOSE, true)
    back.transition = back.transition + ', opacity 140ms linear 360ms'
    back.opacity = 0
    n.hero.setStyle(back)
  }
}

function scroll(event, owner) {
  var state = owner.getState()
  if (!state.geo || state.phase !== 'open')
    return
  collapse(owner, state.geo, event.detail.scrollTop)
}

module.exports = {
  move: move,
  scroll: scroll,
}
/* eslint-enable no-var, vars-on-top, prefer-template, object-shorthand */
</script>

<template>
  <view
    class="ctxa-wbd fixed bottom-0 left-0 right-0 top-0 z-50"
    :class="[themeClass, { 'ctxa-wbd--visible': visible, 'ctxa-wbd--reduce': !motionAllowed }]"
    :aria-hidden="!visible"
  >
    <view class="ctxa-wbd__scrim absolute bottom-0 left-0 right-0 top-0 bg-ctxa-scrim" :class="{ 'ctxa-wbd__scrim--on': scrimOn }" aria-label="关闭词本详情" @touchmove.stop.prevent @tap="emit('close')" />
    <view
      class="ctxa-wbd__surface absolute bottom-0 left-0 right-0 overflow-hidden"
      :class="{ 'ctxa-wbd__surface--shown': cardIn }"
      :style="{ 'top': `${surfaceTop}px`, '--ctxa-wbd-hero': `${heroHeight}px` }"
      :motion="motion"
      :change:motion="wbd.move"
      role="dialog"
      :aria-label="`词本详情，${title}`"
      @touchmove.stop
    >
      <!-- Upper card: the titled cover itself, inset 16px, behind the lower card. Moved by WXS only. -->
      <view class="ctxa-wbd__hero absolute left-[16px] right-[16px] top-0 z-1 overflow-hidden rounded-[20px] bg-ctxa-surface-strong" aria-hidden="true">
        <image v-if="showCover" class="block w-full" :src="coverUrl!" mode="widthFix" @error="coverFailed = true" />
        <view v-else class="h-full flex items-center justify-center text-ctxa-ink-tertiary">
          <view class="i-hugeicons-catalogue h-[40px] w-[40px]" />
        </view>
        <view class="ctxa-wbd__shade absolute bottom-0 left-0 right-0 h-[30%]" />
      </view>

      <!-- Compact bar: the upper card lands on its thumbnail; title and background fade in last. -->
      <view class="ctxa-wbd__bar pointer-events-none absolute left-0 right-0 top-0 z-4 h-[104px] flex items-center gap-[14px] pl-[20px] pr-[64px]" aria-hidden="true">
        <view class="ctxa-wbd__bar-bg absolute left-0 right-0 top-0 rounded-t-[26px] opacity-0" />
        <view class="ctxa-wbd__bar-edge absolute left-0 right-0 top-full h-[18px] opacity-0" />
        <view class="ctxa-wbd__bar-thumb relative h-[80px] w-[64px] flex-none overflow-hidden rounded-[10px] bg-ctxa-surface-strong opacity-0">
          <image v-if="showCover" class="block w-full" :src="coverUrl!" mode="widthFix" />
        </view>
        <!-- Same order as the home title: the Chinese name small on top, the English name below. -->
        <view v-if="barEnglishTitle" class="ctxa-wbd__bar-title min-w-0 flex flex-1 flex-col gap-[2px] opacity-0">
          <text class="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] text-ctxa-ink-secondary font-700 leading-[1.4] tracking-[0.02em]">
            {{ title }}
          </text>
          <text class="ctxa-wbd__bar-english overflow-hidden text-ellipsis whitespace-nowrap text-[20px] text-ctxa-ink" lang="en">
            {{ barEnglishTitle }}
          </text>
        </view>
        <text v-else class="ctxa-wbd__bar-title min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[20px] text-ctxa-ink font-700 leading-[1.3] opacity-0">
          {{ title }}
        </text>
      </view>

      <view
        class="ctxa-wbd__close absolute right-[22px] top-[30px] z-5 h-[44px] w-[44px] flex items-center justify-center"
        :class="{ 'ctxa-wbd__close--in': chromeIn }"
        role="button"
        aria-label="关闭"
        @tap="emit('close')"
      >
        <view class="ctxa-wbd__close-icon h-[32px] w-[32px] flex items-center justify-center rounded-full">
          <view class="i-hugeicons-cancel-01 h-[16px] w-[16px]" aria-hidden="true" />
        </view>
      </view>

      <!-- Lower card: full width, in front of the upper card, overlapping its bottom 28px. -->
      <view class="ctxa-wbd__sheet absolute bottom-0 left-0 right-0 top-0 z-3" :class="{ 'ctxa-wbd__sheet--in': cardIn, 'ctxa-wbd__sheet--out': cardOut }">
        <scroll-view
          v-for="key in [openKey]"
          :key="key"
          class="ctxa-wbd__scroller h-full overflow-hidden rounded-t-[26px]"
          scroll-y
          enhanced
          bounces
          :show-scrollbar="false"
          :scroll-top="scrollTarget"
          scroll-with-animation
          :lower-threshold="600"
          @scroll="wbd.scroll"
          @scrolltolower="showMoreWords"
        >
          <view class="ctxa-wbd__spacer pointer-events-none" />
          <view class="ctxa-wbd__content relative flex flex-col gap-[22px] rounded-t-[26px] bg-ctxa-surface px-[20px] pt-[22px]">
            <view class="flex flex-col gap-[10px]">
              <text v-if="scope" class="text-[13px] text-ctxa-ink-secondary font-700 leading-[1.4]">
                {{ scope }}
              </text>
              <text v-if="description" class="text-[16px] text-ctxa-ink-secondary leading-[1.6]">
                {{ description }}
              </text>
            </view>

            <view role="text" :aria-label="detail.label">
              <view class="flex items-baseline justify-between text-[14px] text-ctxa-ink-secondary tabular-nums" aria-hidden="true">
                <text>完整学完</text>
                <view class="flex items-baseline gap-ctxa-1">
                  <text class="text-[32px] text-ctxa-ink font-700 leading-none">
                    {{ displayed ?? detail.completed }}
                  </text>
                  <text class="text-[14px] text-ctxa-ink-tertiary">
                    / {{ detail.total }}
                  </text>
                </view>
              </view>
              <view class="mt-[10px] h-[8px] overflow-hidden rounded-ctxa-round bg-ctxa-surface-strong" aria-hidden="true">
                <view
                  class="ctxa-wbd__fill h-full rounded-ctxa-round bg-ctxa-accent"
                  :class="{ 'ctxa-wbd__fill--some': filled && detail.completed > 0 }"
                  :style="{ width: barWidth }"
                />
              </view>
            </view>

            <view v-if="detail.access?.kind === 'trial'" class="flex flex-col rounded-ctxa-md bg-ctxa-surface-muted p-ctxa-4">
              <view class="flex items-center justify-between gap-ctxa-3">
                <text class="text-[15px] text-ctxa-ink font-700">
                  试学中
                </text>
                <view class="flex items-center gap-[4px] rounded-[8px] bg-ctxa-surface px-[8px] py-[3px]">
                  <view class="i-ph-lock-simple h-[13px] w-[13px] text-ctxa-accent" aria-hidden="true" />
                  <text class="text-[12px] text-ctxa-ink-secondary font-700">
                    付费词本
                  </text>
                </view>
              </view>
              <text class="mb-[14px] mt-[8px] text-[14px] text-ctxa-ink-secondary leading-[1.55]">
                前 {{ detail.access.trialWordCount }} 个词可以免费学习，学习记录会保留。取得词本权益后，可以学习全部 {{ detail.access.total }} 个词。
              </text>
              <view class="h-[6px] overflow-hidden rounded-ctxa-round bg-ctxa-surface-strong" aria-hidden="true">
                <view
                  class="h-full rounded-ctxa-round bg-ctxa-accent"
                  :style="{ width: `${detail.access.trialWordCount ? detail.access.trialCompleted / detail.access.trialWordCount * 100 : 0}%` }"
                />
              </view>
              <view class="mt-[6px] flex justify-between text-[12px] text-ctxa-ink-tertiary tabular-nums">
                <text>试学进度</text>
                <text>{{ detail.access.trialCompleted }} / {{ detail.access.trialWordCount }}</text>
              </view>
              <view class="mt-[14px]">
                <CtxaButton variant="secondary" @click="emit('unlock')">
                  {{ WORDBOOK_UNLOCK_ACTION }}
                </CtxaButton>
              </view>
            </view>
            <view v-else-if="detail.access?.kind === 'unlocked'" class="flex items-center justify-between gap-ctxa-3 rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-4 py-ctxa-3">
              <text class="text-[15px] text-ctxa-ink font-700">
                已解锁全部词
              </text>
              <text class="text-[13px] text-ctxa-ink-secondary">
                {{ detail.access.term }}
              </text>
            </view>

            <view class="grid grid-cols-2 gap-ctxa-4" role="group" aria-label="词本练习记录" aria-hidden="true">
              <view v-for="fact in detail.facts" :key="fact.key" class="min-w-0 flex flex-col gap-[3px]">
                <text class="text-[12px] text-ctxa-ink-tertiary">
                  {{ fact.label }}
                </text>
                <text class="text-[17px] text-ctxa-ink font-700 leading-[1.35] tabular-nums">
                  {{ fact.value }}
                </text>
              </view>
            </view>

            <!-- #134: the words, two tiles a row; no rules, sections only on a trial wordbook. -->
            <view v-if="words?.total" class="flex flex-col" role="group" aria-label="词本词条">
              <view class="flex items-center justify-between gap-ctxa-3">
                <view class="flex items-baseline gap-[6px]">
                  <text class="text-[17px] text-ctxa-ink font-700">
                    词条
                  </text>
                  <text class="text-[14px] text-ctxa-ink-tertiary tabular-nums">
                    {{ words.total }} 词
                  </text>
                </view>
                <view
                  v-if="words.currentKey"
                  class="h-[32px] flex items-center gap-[4px] rounded-full bg-ctxa-surface-muted px-[12px] text-[13px] text-ctxa-accent-strong font-700"
                  role="button"
                  aria-label="定位到下一个要学的词"
                  hover-class="ctxa-wbd__pressed"
                  @tap="locateCurrent"
                >
                  <view class="i-ph-crosshair-simple h-[14px] w-[14px]" aria-hidden="true" />
                  <text>定位到当前</text>
                </view>
              </view>
              <view v-for="section in visibleSections" :key="section.key" class="flex flex-col">
                <view v-if="section.title" class="mb-[8px] mt-[18px] flex items-center gap-[6px] text-[13px] text-ctxa-ink-secondary font-700">
                  <view v-if="section.key === 'locked'" class="i-ph-lock-simple h-[13px] w-[13px] text-ctxa-accent" aria-hidden="true" />
                  <text>{{ section.title }}</text>
                </view>
                <view class="grid grid-cols-2 gap-[8px]" :class="{ 'mt-[12px]': !section.title }">
                  <view
                    v-for="tile in section.words"
                    :key="tile.key"
                    class="ctxa-wbd__tile relative min-h-[64px] min-w-0 flex flex-col justify-center gap-[2px] rounded-[14px] px-[12px] py-[10px]"
                    :class="{ 'ctxa-wbd__tile--locked': tile.locked, 'ctxa-wbd__tile--current': tile.current }"
                    role="button"
                    :aria-label="tileLabel(tile)"
                    hover-class="ctxa-wbd__pressed"
                    @tap="emit('word', tile)"
                  >
                    <text class="ctxa-wbd__tile-word max-w-[calc(100%-24px)] overflow-hidden text-ellipsis whitespace-nowrap text-[16px] text-ctxa-ink font-700 leading-[1.35]" lang="en">
                      {{ tile.word }}
                    </text>
                    <text class="[font-family:var(--ctxa-font-phonetic)] overflow-hidden text-ellipsis whitespace-nowrap text-[12px] text-ctxa-ink-tertiary leading-[1.4]">
                      {{ tile.phonetic }}
                    </text>
                    <view class="absolute right-[10px] top-[10px] flex items-center text-[12px] text-ctxa-ink-tertiary tabular-nums" aria-hidden="true">
                      <view v-if="tile.locked" class="i-ph-lock-simple h-[16px] w-[16px] text-ctxa-accent" />
                      <view v-else-if="tile.done" class="i-ph-check-circle h-[18px] w-[18px] text-ctxa-accent" />
                      <text v-else-if="tile.progress">
                        {{ tile.progress }}
                      </text>
                    </view>
                  </view>
                </view>
              </view>
            </view>
          </view>
        </scroll-view>
      </view>

      <!-- The resume button stays pinned to the bottom and rises with the lower card. -->
      <view class="ctxa-wbd__cta absolute bottom-0 left-0 right-0 z-5 px-[20px] pt-[20px]" :class="{ 'ctxa-wbd__sheet--in': cardIn, 'ctxa-wbd__sheet--out': cardOut }">
        <slot name="action" />
      </view>
    </view>
  </view>
</template>

<style scoped>
.ctxa-wbd {
  visibility: hidden;
  pointer-events: none;
}

.ctxa-wbd--visible {
  visibility: visible;
  pointer-events: auto;
}

.ctxa-wbd__scrim {
  opacity: 0;
  transition: opacity 440ms ease;
}

.ctxa-wbd__scrim--on {
  opacity: 1;
}

.ctxa-wbd__hero {
  height: var(--ctxa-wbd-hero);
  box-shadow: 0 18px 44px rgba(8, 10, 8, 0.32);
  transform-origin: 0 0;
  will-change: transform;
}

/* A faint bottom shade deepens the overlap with the lower card. */
.ctxa-wbd__shade {
  background: linear-gradient(to top, rgba(8, 10, 8, 0.28), rgba(8, 10, 8, 0));
}

/* One tone darker than the card, solid across the bar, with a 24px tail that fades out instead of a line. */
.ctxa-wbd__bar-bg,
.ctxa-wbd__bar-edge {
  z-index: -1;
}

.ctxa-wbd__bar-bg {
  bottom: -24px;
  background: linear-gradient(180deg, var(--ctxa-canvas) 104px, rgba(0, 0, 0, 0));
}

.ctxa-wbd__bar-edge {
  background: linear-gradient(180deg, rgba(8, 10, 8, 0.1), rgba(8, 10, 8, 0));
}

.ctxa-wbd__close {
  opacity: 0;
  transition: opacity 260ms ease;
}

.ctxa-wbd__close--in {
  opacity: 1;
}

.ctxa-wbd__close-icon {
  background-color: rgba(10, 8, 24, 0.32);
  color: #ffffff;
  transition: background-color 160ms ease, color 160ms ease;
}

.ctxa-wbd__spacer {
  height: calc(var(--ctxa-wbd-hero) - 28px);
}

.ctxa-wbd__content {
  min-height: calc(100% - 104px);
  padding-bottom: calc(112px + env(safe-area-inset-bottom));
  box-shadow: 0 -16px 42px rgba(8, 10, 8, 0.34);
}

.ctxa-wbd__cta {
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0), var(--ctxa-surface) 30%);
}

/* The lower card and its button rise after the cover has mostly landed, and drop away on close. */
.ctxa-wbd__sheet,
.ctxa-wbd__cta {
  transform: translate3d(0, 100%, 0);
}

.ctxa-wbd__sheet--in {
  transform: none;
  transition: transform 640ms cubic-bezier(0.32, 0.72, 0, 1);
}

.ctxa-wbd__sheet--out {
  transform: translate3d(0, 100%, 0);
  transition: transform 380ms cubic-bezier(0.4, 0, 1, 1);
}

.ctxa-wbd__fill {
  transition: width 760ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

/* A share too small to see still shows that learning has started. */
.ctxa-wbd__fill--some {
  min-width: 6px;
}

/* The English name in the collapsed bar: the home title's word face; the ellipsis box keeps descender room. */
.ctxa-wbd__bar-english {
  padding-bottom: 0.12em;
  font-family: var(--ctxa-font-word);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.02em;
}

/* Word tiles (#134): learnable words sit on a light tile, locked ones read as disabled. Dark lifts the
   learnable tile a step above the card and sinks the locked one below it. */
.ctxa-wbd__tile {
  background-color: var(--ctxa-surface-muted);
  transition: transform 120ms ease;
}

.ctxa-wbd__tile--locked {
  background-color: var(--ctxa-canvas);
}

.ctxa-theme-light .ctxa-wbd__tile {
  background-color: var(--ctxa-canvas);
}

.ctxa-theme-light .ctxa-wbd__tile--locked {
  background-color: var(--ctxa-surface-strong);
}

.ctxa-wbd__tile--locked .ctxa-wbd__tile-word {
  color: var(--ctxa-ink-tertiary);
}

.ctxa-wbd__tile--current {
  box-shadow: inset 0 0 0 1.5px var(--ctxa-accent);
}

.ctxa-wbd__pressed {
  transform: scale(0.97);
}

/* Reduced motion: no flight, slide or shrink; the layer fades in and out in 200ms. */
.ctxa-wbd--reduce .ctxa-wbd__surface {
  opacity: 0;
  transition: opacity 200ms ease;
}

.ctxa-wbd--reduce .ctxa-wbd__scrim {
  transition: opacity 200ms ease;
}

.ctxa-wbd--reduce .ctxa-wbd__sheet,
.ctxa-wbd--reduce .ctxa-wbd__cta {
  transform: none;
  transition: none;
}

.ctxa-wbd--reduce .ctxa-wbd__surface--shown {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-wbd__fill {
    transition: none;
  }
}
</style>
