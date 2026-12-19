<script setup lang="ts">
import type { BuddyBundle, BuddySilhouetteVariant } from '@/domain/buddy/manifest'
import type { BuddyWallPeekCue, BuddyWallPeekFrame } from '@/domain/buddy/motion'
import { computed, onUnmounted, ref, watch } from 'vue'
import { buddyWallPeekCues, resolveBuddyPeekExit, resolveBuddyWallPeekLayout } from '@/domain/buddy/motion'
import { usePreferenceStore } from '@/stores/preferences'
import CtxaBuddy from './Buddy.vue'

// The only buddy entrance: the four-frame wall peek (ADR 0040 §2). The side of the container on the
// natural corner is the wall. 1 the crown sneaks out, 2 the wall splits the face and the outer paw
// grips the edge, 3 the buddy leans out and settles, 4 the inner paw waves and the wall-side eye
// winks. Afterwards CtxaBuddy takes over with idle motion and tap reactions; a body tap waves and
// pops the hand arcs here, since the arcs live outside its clip.
// Poses come from the bundle as CSS variables read by @keyframes on the pose layer, which sits
// outside the overflow clip of CtxaBuddy; the grip paw (with its outline) and the motion arcs are sibling
// nodes. Only transform and opacity animate.
// - Unframed (completion dialog): a full-width strip 1.18x the buddy high, anchored to the bottom.
// - Framed (buddy page, onboarding, profile): a square window on the buddy stage; the window edge
//   plays the part of the screen edge.
// - Overlay (answer page goal moment): the same strip pinned to the screen `overlayBottom` above
//   its bottom edge. It takes no layout height and never intercepts taps; the caller renders it as
//   a sibling of the scrolling content so switching questions does not destroy it.
// With `leaveAfter`, the buddy retreats behind the wall and emits `left` once it is gone.

const props = withDefaults(defineProps<{
  bundle: BuddyBundle | null
  /** Buddy box edge in px; a framed window has the same size, a strip is 1.18x as high. */
  size?: number
  label?: string
  framed?: boolean
  /** Pins the strip to the screen instead of the layout; ignores `framed` and `interactive`. */
  overlay?: boolean
  /** Overlay only: CSS distance from the screen bottom to the bottom edge of the strip. */
  overlayBottom?: string
  /** Total stay in ms counted from the entrance, ending with the retreat; omit to stay. */
  leaveAfter?: number
  /** Motion runs only while active, e.g. while the page is shown; a hidden entrance ends settled. */
  active?: boolean
  interactive?: boolean
  /** Idle gestures after the entrance; off plays the entrance only. */
  idle?: boolean
  /** Reopened completion cards show the companion already settled. */
  animate?: boolean
  waitForLayers?: boolean
}>(), {
  size: 136,
  label: '伙伴',
  framed: false,
  overlay: false,
  overlayBottom: '0px',
  active: true,
  interactive: true,
  idle: true,
  animate: true,
  waitForLayers: false,
})

const emit = defineEmits<{
  /** The art could not load; the buddy is hidden and callers may show a placeholder. */
  failed: []
  /** The art has loaded and the entrance starts; callers may time companion lines from here. */
  shown: []
  /** A `leaveAfter` buddy has retreated and is no longer rendered. */
  left: []
}>()

/** waiting: before the art loads · entering: the 3000 ms timeline · settled: frame 3 at rest · leaving: the retreat. */
type Phase = 'waiting' | 'entering' | 'settled' | 'leaving'
/** tucked: behind the wall · reach: on the edge at the frame-2 height · hold: slid to the shoulder · retract: back behind the wall. */
type Grip = 'tucked' | 'reach' | 'hold' | 'retract'
/** pop plays the arcs once; shown keeps them (the static frame 3). */
type Arcs = '' | 'pop' | 'shown'

const preferences = usePreferenceStore()
const phase = ref<Phase>('waiting')
const frame = ref<BuddyWallPeekFrame>(0)
const grip = ref<Grip>('tucked')
const headArcs = ref<Arcs>('')
const handArcs = ref<Arcs>('')
const ready = ref(false)
const failed = ref(false)
const gone = ref(false)
const buddy = ref<InstanceType<typeof CtxaBuddy> | null>(null)
const timers = new Set<ReturnType<typeof setTimeout>>()
const entranceTimers = new Set<ReturnType<typeof setTimeout>>()

const layout = computed(() => props.bundle ? resolveBuddyWallPeekLayout(props.bundle, props.size) : null)
const visible = computed(() => Boolean(props.bundle && layout.value && !failed.value && !gone.value))
// A different bundle remounts the player, so its body layer loads (and reports ready) again.
const bundleKey = computed(() => props.bundle ? `${props.bundle.buddyId}:${props.bundle.form}:${props.bundle.version}` : '')
const framedWindow = computed(() => props.framed && !props.overlay)
const tappable = computed(() => props.interactive && !props.overlay)
/** Light theme: paper shadow; dark theme: sticker rim. Switching theme swaps the layers at once. */
const silhouette = computed<BuddySilhouetteVariant>(() => preferences.resolvedTheme.value === 'dark' ? 'rim' : 'shadow')
/** The outer paw drawn on the wall, with its own outline of the current variant. */
const gripLayers = computed(() => {
  const side = props.bundle?.entrance.grip.side
  return props.bundle?.layers.filter(layer => (
    (layer.role === 'hand' && layer.side === side)
    || (layer.role === 'silhouette' && layer.part === 'hand' && layer.side === side && layer.variant === silhouette.value)
  )) ?? []
})
const ARC_GROUPS = ['head', 'hand'] as const

function arcClass(group: typeof ARC_GROUPS[number]) {
  const state = group === 'head' ? headArcs.value : handArcs.value
  return state ? `ctxa-buddy-peek__arcs--${state}` : ''
}
const poseClass = computed(() => ({
  waiting: '',
  entering: 'ctxa-buddy-peek__pose--enter',
  settled: 'ctxa-buddy-peek__pose--rest',
  leaving: 'ctxa-buddy-peek__pose--exit',
}[phase.value]))
const stripStyle = computed(() => {
  if (framedWindow.value)
    return { width: `${props.size}px`, height: `${props.size}px`, background: `var(--ctxa-buddy-stage, ${props.bundle?.background ?? 'transparent'})` }
  const height = `${Math.round(props.size * 1.18)}px`
  return props.overlay ? { height, bottom: props.overlayBottom } : { height }
})

function later(run: () => void, ms: number, set = timers) {
  const timer = setTimeout(() => {
    set.delete(timer)
    run()
  }, ms)
  set.add(timer)
}

function clearTimers(set: Set<ReturnType<typeof setTimeout>>) {
  set.forEach(timer => clearTimeout(timer))
  set.clear()
}

function prefersReducedMotion() {
  let reduced = false
  // #ifdef H5
  if (typeof window !== 'undefined')
    reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // #endif
  return reduced
}

/** Restarts the arcs' one-shot animation even when the same group pops twice. */
function popArcs(group: typeof headArcs) {
  group.value = ''
  later(() => {
    group.value = 'pop'
  }, 20, entranceTimers)
}

/** A settled body tap waves; the arcs beside the hand live here, outside the clip of CtxaBuddy. */
function popHandArcs() {
  popArcs(handArcs)
}

/** Frame 3 at rest, without motion: reduced motion, reopened cards and entrances cut short. */
function settleStill() {
  clearTimers(entranceTimers)
  frame.value = 3
  phase.value = 'settled'
  grip.value = 'hold'
  headArcs.value = 'shown'
  handArcs.value = ''
}

function playCue(cue: BuddyWallPeekCue) {
  const player = buddy.value
  const toCentre = layout.value?.corner === 'left' ? 1 : -1
  switch (cue.kind) {
    case 'frame':
      frame.value = cue.frame
      break
    case 'ear-twitch':
      player?.twitchEars()
      break
    case 'grip-reach':
      grip.value = 'reach'
      break
    case 'glance': // the one visible eye looks toward the screen centre and blinks
      player?.glance(toCentre, -0.2, 900)
      break
    case 'grip-hold':
      grip.value = 'hold'
      break
    case 'ear-settle':
      player?.settleEars()
      break
    case 'head-arcs':
      popArcs(headArcs)
      break
    case 'eyewear-push':
      player?.pushEyewear(true)
      break
    case 'wave':
      player?.wave()
      break
    case 'hand-arcs':
      popArcs(handArcs)
      break
    case 'wink':
      player?.wink()
      break
    case 'settled':
      phase.value = 'settled'
      break
  }
}

function startEntrance() {
  phase.value = 'entering'
  const eyewear = props.bundle?.layers.some(layer => layer.role === 'eyewear') ?? false
  for (const cue of buddyWallPeekCues({ eyewear })) {
    if (cue.at === 0)
      playCue(cue)
    else
      later(() => playCue(cue), cue.at, entranceTimers)
  }
}

/** Under reduced motion the retreat class hides the buddy at once; the stay keeps its length. */
function scheduleExit() {
  if (props.leaveAfter === undefined)
    return
  const { exitAt, goneAt } = resolveBuddyPeekExit(props.leaveAfter)
  later(() => {
    clearTimers(entranceTimers)
    phase.value = 'leaving'
    grip.value = 'retract'
    headArcs.value = ''
    handArcs.value = ''
  }, exitAt)
  later(() => {
    gone.value = true
    emit('left')
  }, goneAt)
}

/** The entrance waits for the body art, so the buddy never sneaks out as an empty box. */
function onReady() {
  if (ready.value)
    return
  ready.value = true
  emit('shown')
  scheduleExit()
  if (!props.animate || !props.active || prefersReducedMotion())
    settleStill()
  else
    startEntrance()
}

function onFailed() {
  failed.value = true
  clearTimers(entranceTimers)
  clearTimers(timers)
  emit('failed')
}

// A hidden page stops all motion: a half-played entrance does not resume but shows frame 3, cues
// still pending after the pose settled (a late wink) are dropped, and running gestures end.
watch(() => props.active, (active) => {
  if (active)
    return
  if (phase.value === 'entering') {
    settleStill()
  }
  else {
    clearTimers(entranceTimers)
    if (headArcs.value === 'pop')
      headArcs.value = ''
    if (handArcs.value === 'pop')
      handArcs.value = ''
  }
  buddy.value?.stop()
})

watch(bundleKey, () => {
  clearTimers(entranceTimers)
  clearTimers(timers)
  ready.value = false
  failed.value = false
  gone.value = false
  phase.value = 'waiting'
  frame.value = 0
  grip.value = 'tucked'
  headArcs.value = ''
  handArcs.value = ''
})

onUnmounted(() => {
  clearTimers(entranceTimers)
  clearTimers(timers)
})
</script>

<template>
  <view
    v-if="visible && bundle && layout"
    class="ctxa-buddy-peek overflow-hidden"
    :class="[
      framedWindow ? 'rounded-ctxa-md' : 'pointer-events-none',
      overlay ? 'fixed left-0 right-0 z-18 mx-auto max-w-[440px] w-full' : 'relative',
    ]"
    :style="stripStyle"
    :aria-hidden="overlay ? 'true' : undefined"
  >
    <view
      class="ctxa-buddy-peek__motion absolute bottom-0"
      :class="[
        tappable ? 'pointer-events-auto' : 'pointer-events-none',
        layout.corner === 'left' ? 'left-0 ctxa-buddy-peek__motion--left' : 'right-0 ctxa-buddy-peek__motion--right',
        ready ? '' : 'ctxa-buddy-peek__motion--waiting',
      ]"
      :style="{ ...layout.style, 'width': `${size}px`, 'height': `${size}px`, '--ctxa-arc-width': layout.arcWidth }"
      :data-frame="frame"
    >
      <view class="ctxa-buddy-peek__pose" :class="poseClass">
        <CtxaBuddy
          :key="bundleKey"
          ref="buddy"
          :bundle="bundle"
          :size="size"
          :framed="false"
          wall
          :silhouette="silhouette"
          :active="phase === 'settled' && active && idle"
          :interactive="tappable"
          :label="label"
          :wait-for-layers="waitForLayers"
          @ready="onReady"
          @failed="onFailed"
          @waved="popHandArcs"
        />
        <view
          v-for="group in ARC_GROUPS"
          :key="group"
          class="ctxa-buddy-peek__arcs"
          :class="arcClass(group)"
          :style="layout.arcs[group].style"
        >
          <view
            v-for="(ring, index) in layout.arcs[group].rings"
            :key="index"
            class="ctxa-buddy-peek__arc"
            :style="{ ...ring, animationDelay: `${index * 90}ms` }"
          />
        </view>
      </view>
      <view
        class="ctxa-buddy-peek__grip"
        :class="`ctxa-buddy-peek__grip--${grip}`"
        :style="{ transformOrigin: layout.grip.origin }"
      >
        <image
          v-for="layer in gripLayers"
          :key="layer.url"
          class="ctxa-buddy-peek__grip-layer"
          :class="layer.role === 'silhouette' ? `ctxa-buddy-peek__grip-layer--${layer.variant}` : ''"
          :src="layer.url"
          mode="scaleToFill"
        />
      </view>
    </view>
  </view>
</template>

<style scoped>
/* iOS can leak rounded overflow while children transform; a compositing layer keeps the clip. */
.ctxa-buddy-peek {
  transform: translateZ(0);
}

.ctxa-buddy-peek__pose,
.ctxa-buddy-peek__grip,
.ctxa-buddy-peek__grip-layer {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

.ctxa-buddy-peek__pose {
  transform-origin: 50% 100%;
  transform: translate(var(--ctxa-peek-hidden-x), var(--ctxa-peek-hidden-y)) rotate(var(--ctxa-peek-hidden-r));
}

.ctxa-buddy-peek__pose--rest {
  transform: translate(var(--ctxa-peek-rest-x), var(--ctxa-peek-rest-y)) rotate(var(--ctxa-peek-rest-r));
}

/* The resting transform underneath keeps frame 3 when keyframes cannot play. */
.ctxa-buddy-peek__pose--enter {
  transform: translate(var(--ctxa-peek-rest-x), var(--ctxa-peek-rest-y)) rotate(var(--ctxa-peek-rest-r));
  animation: ctxa-buddy-wall-peek-enter 3000ms linear both;
}

.ctxa-buddy-peek__pose--exit {
  transform: translate(var(--ctxa-peek-out-x), var(--ctxa-peek-out-y)) rotate(var(--ctxa-peek-out-r));
  animation: ctxa-buddy-wall-peek-exit 700ms linear both;
}

/* The grip paw: the outer hand of the bundle, turned onto the wall edge; it slides with the shoulder. */
.ctxa-buddy-peek__grip {
  transform: translate(var(--ctxa-grip-out-x), var(--ctxa-grip-y2)) rotate(var(--ctxa-grip-r));
  transition: transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1.25);
}

.ctxa-buddy-peek__grip--reach {
  transform: translate(var(--ctxa-grip-x), var(--ctxa-grip-y2)) rotate(var(--ctxa-grip-r));
}

.ctxa-buddy-peek__grip--hold {
  transform: translate(var(--ctxa-grip-x), var(--ctxa-grip-y3)) rotate(var(--ctxa-grip-r));
  transition-duration: 440ms;
  transition-timing-function: cubic-bezier(0.3, 0.7, 0.3, 1.1);
}

.ctxa-buddy-peek__grip--retract {
  transform: translate(var(--ctxa-grip-out-x), var(--ctxa-grip-y3)) rotate(var(--ctxa-grip-r));
  transition-duration: 220ms;
  transition-timing-function: ease-in;
}

.ctxa-buddy-peek__grip-layer--shadow {
  opacity: 0.12;
  transform: translate(1.2%, 1.8%);
}

.ctxa-buddy-peek__grip-layer--rim {
  opacity: 0.94;
}

/* Motion arcs: two concentric border arcs per group, open toward the wall, in the silhouette colour. */
.ctxa-buddy-peek__arcs {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.ctxa-buddy-peek__arc {
  position: absolute;
  box-sizing: border-box;
  border: 0 solid transparent;
  border-radius: 50%;
  opacity: 0;
}

.ctxa-buddy-peek__motion--right .ctxa-buddy-peek__arc {
  border-left: var(--ctxa-arc-width) solid var(--ctxa-buddy-arc);
}

.ctxa-buddy-peek__motion--left .ctxa-buddy-peek__arc {
  border-right: var(--ctxa-arc-width) solid var(--ctxa-buddy-arc);
}

.ctxa-buddy-peek__arcs--pop .ctxa-buddy-peek__arc {
  animation: ctxa-buddy-arc-pop 900ms cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.ctxa-buddy-peek__arcs--shown .ctxa-buddy-peek__arc {
  opacity: 1;
}

/* Reduced motion: frame 3 appears at rest once its art has loaded, never as an empty box, and
   disappears at once when its stay ends. */
@media (prefers-reduced-motion: reduce) {
  .ctxa-buddy-peek__motion--waiting,
  .ctxa-buddy-peek__pose--exit {
    visibility: hidden;
  }

  .ctxa-buddy-peek__pose--enter,
  .ctxa-buddy-peek__pose--exit {
    animation: none;
  }

  .ctxa-buddy-peek__grip {
    transform: translate(var(--ctxa-grip-x), var(--ctxa-grip-y3)) rotate(var(--ctxa-grip-r));
    transition: none;
  }

  .ctxa-buddy-peek__grip--retract {
    visibility: hidden;
  }

  .ctxa-buddy-peek__arcs--pop .ctxa-buddy-peek__arc {
    animation: none;
    opacity: 0;
  }
}

@keyframes ctxa-buddy-wall-peek-enter {
  0% { transform: translate(var(--ctxa-peek-hidden-x), var(--ctxa-peek-hidden-y)) rotate(var(--ctxa-peek-hidden-r)); animation-timing-function: cubic-bezier(0.2, 0.8, 0.3, 1); }
  12% { transform: translate(var(--ctxa-peek-crown-x), var(--ctxa-peek-crown-y)) rotate(var(--ctxa-peek-crown-r)); animation-timing-function: ease-in-out; }
  17% { transform: translate(var(--ctxa-peek-bob-x), var(--ctxa-peek-bob-y)) rotate(var(--ctxa-peek-bob-r)); animation-timing-function: ease-in-out; }
  23% { transform: translate(var(--ctxa-peek-crown-x), var(--ctxa-peek-crown-y)) rotate(var(--ctxa-peek-crown-r)); animation-timing-function: cubic-bezier(0.3, 0.7, 0.3, 1); }
  36% { transform: translate(var(--ctxa-peek-split-x), var(--ctxa-peek-split-y)) rotate(var(--ctxa-peek-split-r)); animation-timing-function: linear; }
  52% { transform: translate(var(--ctxa-peek-split-x), var(--ctxa-peek-split-y)) rotate(var(--ctxa-peek-split-r)); animation-timing-function: cubic-bezier(0.25, 0.8, 0.35, 1); }
  64% { transform: translate(var(--ctxa-peek-overshoot-x), var(--ctxa-peek-overshoot-y)) rotate(var(--ctxa-peek-overshoot-r)); animation-timing-function: ease-in-out; }
  72% { transform: translate(var(--ctxa-peek-settle-x), var(--ctxa-peek-settle-y)) rotate(var(--ctxa-peek-settle-r)); animation-timing-function: ease-in-out; }
  80%, 100% { transform: translate(var(--ctxa-peek-rest-x), var(--ctxa-peek-rest-y)) rotate(var(--ctxa-peek-rest-r)); }
}

/* Retreat (700ms): frame 3 back through the split pose to behind the wall. */
@keyframes ctxa-buddy-wall-peek-exit {
  0% { transform: translate(var(--ctxa-peek-rest-x), var(--ctxa-peek-rest-y)) rotate(var(--ctxa-peek-rest-r)); animation-timing-function: ease-in; }
  35% { transform: translate(var(--ctxa-peek-split-x), var(--ctxa-peek-split-y)) rotate(var(--ctxa-peek-split-r)); animation-timing-function: cubic-bezier(0.5, 0, 0.8, 0.4); }
  100% { transform: translate(var(--ctxa-peek-out-x), var(--ctxa-peek-out-y)) rotate(var(--ctxa-peek-out-r)); }
}

@keyframes ctxa-buddy-arc-pop {
  0% { opacity: 0; transform: scale(0.6); }
  24% { opacity: 1; transform: scale(1); }
  70% { opacity: 1; transform: scale(1.04); }
  100% { opacity: 0; transform: scale(1.1); }
}
</style>
