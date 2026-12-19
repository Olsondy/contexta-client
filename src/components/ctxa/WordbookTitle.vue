<script setup lang="ts">
import type { TitleFit } from '@/domain/word-group'
import { computed, getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { fitTitleLines } from '@/domain/word-group'

// WeChat wraps a component in a host node with no size; without it the root cannot fill its parent.
defineOptions({ options: { virtualHost: true } })

const props = defineProps<{
  /** Small line above the name: the Chinese wordbook name. */
  caption: string
  /** The wordbook's English name; set large and broken into lines to fill the space. */
  name: string
  /** While the progress drawer is up: one small line at the top that fills the row (ADR 0042). */
  compact?: boolean
}>()

// Client ADR 0042: caption and name sit as one block, centred in the room between the top bar and the cards.
const MEASURED_AT = 100
const CAPTION_GAP = 8
/** Line height of the one-line name shown with the drawer, and the room kept under it for descenders. */
const ONE_LINE_HEIGHT = 1.25
const ONE_LINE_DESCENDER = 0.12
/** Compact layer: 2px top offset, the 13px caption line and the 6px gap above the name. */
const COMPACT_ABOVE_NAME = 2 + 18 + 6

const instance = getCurrentInstance()
const words = computed(() => props.name.trim().split(/\s+/).filter(Boolean))
const fit = ref<TitleFit | null>(null)
const oneLineSize = ref(24)
let measurement = 0

interface Box {
  width?: number
  height?: number
}

let retry: ReturnType<typeof setTimeout> | undefined

async function measure(attempt = 0) {
  clearTimeout(retry)
  const current = ++measurement
  await nextTick()
  uni.createSelectorQuery()
    .in(instance?.proxy)
    .select('.ctxa-wordbook-title')
    .boundingClientRect(() => {})
    .select('.ctxa-wordbook-title__caption')
    .boundingClientRect(() => {})
    .select('.ctxa-wordbook-title__probe-line')
    .boundingClientRect(() => {})
    .selectAll('.ctxa-wordbook-title__probe-word')
    .boundingClientRect(() => {})
    .exec((results) => {
      if (current !== measurement)
        return
      const [box, caption, line, wordBoxes] = (results ?? []) as [Box | null, Box | null, Box | null, Box[] | null]
      const wordWidths = (wordBoxes ?? []).map(word => word.width ?? 0)
      // Layout or the web font can land after mount on WeChat; ask again briefly.
      if (!box?.width || !box.height || wordWidths.length !== words.value.length || wordWidths.some(width => !width)) {
        if (attempt < 8)
          retry = setTimeout(() => void measure(attempt + 1), 100)
        return
      }
      const joined = line?.width ?? 0
      if (joined)
        oneLineSize.value = Math.max(16, Math.min(30, Math.round(MEASURED_AT * box.width * 0.94 / joined)))
      const spaceWidth = words.value.length > 1
        ? Math.max(0, (joined - wordWidths.reduce((sum, width) => sum + width, 0)) / (words.value.length - 1))
        : 0
      fit.value = fitTitleLines({
        words: words.value,
        wordWidths,
        spaceWidth,
        measuredAt: MEASURED_AT,
        columnWidth: box.width,
        availableHeight: box.height - (caption?.height ?? 0) - CAPTION_GAP,
      })
    })
}

watch(() => props.name, () => void measure())
onMounted(() => void measure())
onUnmounted(() => clearTimeout(retry))
/** Bottom of the one-line name inside the title box; the drawer lifts the cards to just below it. */
function compactBottom(): number {
  return COMPACT_ABOVE_NAME + oneLineSize.value * (ONE_LINE_HEIGHT + ONE_LINE_DESCENDER)
}
defineExpose({ measure, compactBottom })

// Until (or unless) the fit is measured, the name still shows: wrapped, at a safe size.
const lines = computed(() => fit.value?.lines ?? [props.name])
const nameStyle = computed(() => ({ 'font-size': `${fit.value?.fontSize ?? 36}px` }))
</script>

<template>
  <view class="ctxa-wordbook-title absolute bottom-0 left-0 right-0 top-0 overflow-hidden text-center">
    <view class="ctxa-wordbook-title__full absolute bottom-0 left-0 right-0 top-0 flex flex-col items-center justify-center" :class="{ 'ctxa-wordbook-title__layer--hidden': compact }">
      <text class="ctxa-wordbook-title__caption max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-[13px] text-ctxa-ink-secondary font-700 tracking-[0.02em]">
        {{ caption }}
      </text>
      <view
        class="ctxa-wordbook-title__name mt-[8px] flex flex-col items-center text-ctxa-ink"
        :class="{ 'ctxa-wordbook-title__name--unfitted': !fit }"
        :style="nameStyle"
        role="heading"
        :aria-label="name"
      >
        <text v-for="(line, index) in lines" :key="`${index}-${line}`" class="ctxa-wordbook-title__line block whitespace-nowrap">
          {{ line }}
        </text>
      </view>
    </view>
    <view class="ctxa-wordbook-title__compact absolute left-0 right-0 top-[2px] flex flex-col items-center" :class="{ 'ctxa-wordbook-title__layer--hidden': !compact }" :aria-hidden="!compact">
      <text class="max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-[13px] text-ctxa-ink-secondary font-700 tracking-[0.02em]">
        {{ caption }}
      </text>
      <text class="ctxa-wordbook-title__one mt-[6px] max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-ctxa-ink" :style="{ 'font-size': `${oneLineSize}px` }">
        {{ name }}
      </text>
    </view>
    <!-- Hidden probes at 100px give the word widths to the fit; they never take layout space. -->
    <view class="ctxa-wordbook-title__probes pointer-events-none absolute left-0 top-0" aria-hidden="true">
      <text class="ctxa-wordbook-title__probe ctxa-wordbook-title__probe-line">
        {{ words.join(' ') }}
      </text>
      <text v-for="(word, index) in words" :key="`${index}-${word}`" class="ctxa-wordbook-title__probe ctxa-wordbook-title__probe-word">
        {{ word }}
      </text>
    </view>
  </view>
</template>

<style scoped>
.ctxa-wordbook-title__name,
.ctxa-wordbook-title__one,
.ctxa-wordbook-title__probe {
  font-family: var(--ctxa-font-word);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1;
}

/* Lines sit at line-height 1 so two lines never touch; the last line keeps room for its descenders. */
.ctxa-wordbook-title__name {
  padding-bottom: 0.22em;
  transition: opacity 200ms ease;
}

/* The ellipsis box clips at its padding edge, so the descender room lives inside it. */
.ctxa-wordbook-title__one {
  padding-bottom: 0.12em;
  line-height: 1.25;
}

/* The two-line name and the one-line name cross-fade as the drawer rises and falls. */
.ctxa-wordbook-title__full,
.ctxa-wordbook-title__compact {
  transition: opacity 200ms ease, transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.ctxa-wordbook-title__layer--hidden {
  opacity: 0;
  pointer-events: none;
}

.ctxa-wordbook-title__full.ctxa-wordbook-title__layer--hidden {
  transform: scale(0.6);
  transform-origin: 50% 100%;
}

.ctxa-wordbook-title__compact.ctxa-wordbook-title__layer--hidden {
  transform: translate3d(0, 10px, 0);
}

.ctxa-wordbook-title__name--unfitted .ctxa-wordbook-title__line {
  white-space: normal;
}

.ctxa-wordbook-title__probes {
  visibility: hidden;
}

.ctxa-wordbook-title__probe {
  position: absolute;
  left: 0;
  top: 0;
  font-size: 100px;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-wordbook-title__full,
  .ctxa-wordbook-title__compact,
  .ctxa-wordbook-title__name {
    transition: none;
  }
}
</style>
