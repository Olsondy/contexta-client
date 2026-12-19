<script setup lang="ts">
import { computed } from 'vue'

/**
 * Line drawing for an empty or failed area: an empty shelf (wordbook page), a fan of blank word cards
 * (learning root) or two blank cards (saved page). A dashed front shape means "nothing here yet"; a
 * solid one with the offline mark means the read failed. Built from bordered views rather than SVG so
 * the strokes and fills follow the theme tokens in the WeChat runtime.
 *
 * Geometry is laid out on a 240-wide grid and scaled to `width`; strokes stay 2px at every size.
 */
type Shape = 'shelf' | 'fan' | 'cards'
type Fill = 'surface' | 'muted' | 'none'

interface Rect {
  x: number
  y: number
  w: number
  h: number
  radius: number
  fill: Fill
  dashed?: boolean
  /** Rotation in degrees around (ox, oy) on the grid. */
  rotate?: { angle: number, ox: number, oy: number }
  /** Short ruled lines inside the shape, as [x, y, width] on the grid. */
  lines?: Array<[number, number, number]>
}

const props = withDefaults(defineProps<{
  shape: Shape
  mark?: 'none' | 'heart' | 'offline'
  width: number
}>(), {
  mark: 'none',
})

const GRID_WIDTH = 240
const GRID_HEIGHT: Record<Shape, number> = { shelf: 200, fan: 170, cards: 160 }

const offline = computed(() => props.mark === 'offline')

const rects = computed<Rect[]>(() => {
  if (props.shape === 'shelf') {
    return [
      { x: 40, y: 62, w: 30, h: 118, radius: 3, fill: 'surface', lines: [[48, 82, 14], [48, 160, 14]] },
      { x: 76, y: 44, w: 34, h: 136, radius: 3, fill: 'muted', lines: [[84, 66, 18], [84, 160, 18]] },
      { x: 116, y: 74, w: 26, h: 106, radius: 3, fill: offline.value ? 'surface' : 'none', dashed: !offline.value, rotate: { angle: 14, ox: 116, oy: 180 } },
    ]
  }
  if (props.shape === 'fan') {
    const back = (angle: number): Rect => ({ x: 80, y: 40, w: 80, h: 116, radius: 10, fill: 'muted', rotate: { angle, ox: 120, oy: 250 }, lines: [[96, 70, 48], [104, 84, 32]] })
    return [back(-13), back(13), { x: 80, y: 40, w: 80, h: 116, radius: 10, fill: 'surface', dashed: !offline.value }]
  }
  return [
    { x: 76, y: 20, w: 88, h: 124, radius: 10, fill: 'muted', rotate: { angle: -9, ox: 120, oy: 150 }, lines: [[92, 48, 40], [92, 62, 28]] },
    { x: 82, y: 24, w: 88, h: 124, radius: 10, fill: 'surface', dashed: !offline.value },
  ]
})

/** Where the mark sits, and its size, on the grid. */
const markBox = computed(() => {
  if (props.shape === 'shelf')
    return { cx: 194, cy: 120, size: 34 }
  if (props.shape === 'fan')
    return { cx: 120, cy: 98, size: 30 }
  return { cx: 126, cy: 86, size: 30 }
})

const scale = computed(() => props.width / GRID_WIDTH)
const px = (value: number) => `${Math.round(value * scale.value * 10) / 10}px`

const boxStyle = computed(() => ({ width: px(GRID_WIDTH), height: px(GRID_HEIGHT[props.shape]) }))

function rectStyle(rect: Rect) {
  return {
    left: px(rect.x),
    top: px(rect.y),
    width: px(rect.w),
    height: px(rect.h),
    borderRadius: px(rect.radius),
    ...(rect.rotate
      ? {
          transformOrigin: `${px(rect.rotate.ox - rect.x)} ${px(rect.rotate.oy - rect.y)}`,
          transform: `rotate(${rect.rotate.angle}deg)`,
        }
      : {}),
  }
}

function lineStyle(rect: Rect, line: [number, number, number]) {
  return { left: px(line[0] - rect.x - 1), top: px(line[1] - rect.y - 2), width: px(line[2]) }
}

const shelfStyle = computed(() => ({ left: px(24), top: px(181), width: px(192) }))

const markStyle = computed(() => {
  const { cx, cy, size } = markBox.value
  return { left: px(cx - size / 2), top: px(cy - size / 2), width: px(size), height: px(size), fontSize: px(size) }
})
</script>

<template>
  <view class="relative flex-none" :style="boxStyle" aria-hidden="true">
    <view
      v-for="(rect, index) in rects"
      :key="index"
      class="absolute box-border border-2 border-ctxa-line-strong"
      :class="[
        rect.dashed ? 'border-dashed' : 'border-solid',
        rect.fill === 'surface' ? 'bg-ctxa-surface' : rect.fill === 'muted' ? 'bg-ctxa-surface-muted' : 'bg-transparent',
      ]"
      :style="rectStyle(rect)"
    >
      <view
        v-for="(line, lineIndex) in rect.lines ?? []"
        :key="lineIndex"
        class="absolute h-[2px] rounded-ctxa-round bg-ctxa-line-strong opacity-60"
        :style="lineStyle(rect, line)"
      />
    </view>
    <view v-if="shape === 'shelf'" class="absolute h-[2px] rounded-ctxa-round bg-ctxa-line-strong" :style="shelfStyle" />
    <view
      v-if="mark !== 'none'"
      class="absolute text-ctxa-ink-secondary"
      :class="mark === 'heart' ? 'i-ph-heart' : 'i-hugeicons-wifi-disconnected-03'"
      :style="markStyle"
    />
  </view>
</template>
