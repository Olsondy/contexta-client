<script setup lang="ts">
import type { BuddyBundle, BuddyLayer, BuddySide, BuddySilhouetteVariant } from '@/domain/buddy/manifest'
import type { BuddyIdleAction, BuddyMotionCapabilities, BuddyReaction, BuddyTapAction, BuddyTapZone } from '@/domain/buddy/motion'
import { computed, onUnmounted, ref, watch } from 'vue'
import { buddyArtLayers, buddyLayerSide } from '@/domain/buddy/manifest'
import {
  createBuddyTapTracker,
  nextBuddyIdleDelay,
  pickBuddyIdleAction,
  resolveBuddyMotionCapabilities,
  resolveBuddyTapActions,
  resolveBuddyTilt,
} from '@/domain/buddy/motion'

// Plays a Server-delivered buddy bundle: full-canvas layers stacked in a square window, sparse idle
// actions and tap reactions (ADR 0040 §4); there is no looping breath. Every gesture is a CSS keyframe class (no per-frame script); timers
// only switch classes on and off. The entrance itself belongs to CtxaBuddyPeek.
// Wall mode (ADR 0040 §2): the outer hand is tucked away because the peek player draws it as the
// paw gripping the wall; the inner hand waves, and the wall-side eye winks.

const props = withDefaults(defineProps<{
  bundle: BuddyBundle | null
  /** Window edge in px. */
  size?: number
  /** Idle actions and tap reactions run only while active, e.g. while the page is shown. */
  active?: boolean
  interactive?: boolean
  label?: string
  /** A framed window paints the buddy stage; unframed layers sit directly on the page. */
  framed?: boolean
  /** Wait for every layer before reporting ready, for surfaces that reveal the whole illustration. */
  waitForLayers?: boolean
  /** Theme-dependent paper outline under the artwork; null draws none. */
  silhouette?: BuddySilhouetteVariant | null
  /** Plays inside the wall peek: the hand on the grip side is drawn by the peek player instead. */
  wall?: boolean
}>(), {
  size: 240,
  active: true,
  interactive: true,
  label: '伙伴',
  framed: true,
  waitForLayers: false,
  silhouette: null,
  wall: false,
})

const emit = defineEmits<{
  react: [reaction: BuddyReaction]
  /** The body (or all layers when requested) has loaded. */
  ready: []
  /** A layer failed to load; the player hides itself and callers show a placeholder. */
  failed: []
  /** A body tap waved the inner hand; the peek player pops the hand arcs beside it. */
  waved: []
}>()

type Channel = 'rig' | 'eyes' | 'hands' | 'wave' | 'wink' | 'ears' | 'eyewear'
const IDLE_GESTURES: Record<Channel, string> = { rig: '', eyes: '', hands: '', wave: '', wink: '', ears: '', eyewear: '' }
const gestures = ref<Record<Channel, string>>({ ...IDLE_GESTURES })
/** Glance direction as a share of the `look` offset of each eye; 0, 0 looks straight ahead. */
const look = ref({ x: 0, y: 0 })
const failed = ref(false)
const hearts = ref<Array<{ id: number, x: number, y: number, delay: number }>>([])
/** Pending gesture writes; a newer tap cancels all of them at once. Heart removals keep their own set. */
const gestureTimers = new Set<ReturnType<typeof setTimeout>>()
const heartTimers = new Set<ReturnType<typeof setTimeout>>()
const tracker = createBuddyTapTracker()
let idleTimer: ReturnType<typeof setTimeout> | undefined
let heartId = 0
const loadedLayers = new Set<BuddyLayer>()
let readyEmitted = false

function later(run: () => void, ms: number, timers = gestureTimers) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    run()
  }, ms)
  timers.add(timer)
}

function clearTimers() {
  [gestureTimers, heartTimers].forEach((timers) => {
    timers.forEach(timer => clearTimeout(timer))
    timers.clear()
  })
}

/**
 * Hands every channel to the caller: cancels each pending gesture write (staged blinks, winks,
 * class writes inside play(), glance returns) and clears each active class and the glance.
 * Every tap calls it, so an earlier tap or idle action never overrides the newest reaction.
 */
function takeGestures() {
  gestureTimers.forEach(timer => clearTimeout(timer))
  gestureTimers.clear()
  gestures.value = { ...IDLE_GESTURES }
  look.value = { x: 0, y: 0 }
}

/** Clears the channel first so the same gesture restarts; ends by clearing its own class only. */
function play(channel: Channel, gesture: string, durationMs: number) {
  gestures.value[channel] = ''
  later(() => {
    gestures.value[channel] = gesture
    later(() => {
      if (gestures.value[channel] === gesture)
        gestures.value[channel] = ''
    }, durationMs)
  }, 20)
}

const artLayers = computed(() => props.bundle ? buddyArtLayers(props.bundle) : [])
/** Art plus the silhouettes of the current variant, in stacking order; theme switches swap at once. */
const shownLayers = computed(() => props.bundle?.layers.filter(layer => layer.role !== 'silhouette' || layer.variant === props.silhouette) ?? [])
const has = (role: BuddyLayer['role']) => props.bundle?.layers.some(layer => layer.role === role) ?? false
const hasHands = () => has('hand')
const lean = () => resolveBuddyTilt(props.bundle?.naturalCorner ?? 'bottom-right')
/** The wall-side (outer) and the waving (inner) side; only meaningful in wall mode. */
const wallSide = computed<BuddySide | undefined>(() => props.wall ? props.bundle?.entrance.grip.side : undefined)
const waveSide = computed<BuddySide | undefined>(() => props.wall ? props.bundle?.entrance.wave.side : undefined)
/** Which idle and tap actions this bundle can play; waving needs the inner hand of wall mode. */
const capabilities = computed<BuddyMotionCapabilities | null>(() => {
  if (!props.bundle)
    return null
  const can = resolveBuddyMotionCapabilities(props.bundle)
  return { ...can, hands: can.hands && Boolean(waveSide.value) }
})

const percent = (value: number) => `${Number((value / (props.bundle?.canvas ?? 1) * 100).toFixed(3))}%`

/** Hands and their silhouettes share every class, so the outline moves with the paw. */
function isHandLike(layer: BuddyLayer) {
  return layer.role === 'hand' || (layer.role === 'silhouette' && layer.part === 'hand')
}

function layerClass(layer: BuddyLayer) {
  const classes = [`ctxa-buddy__layer--${layer.role}`]
  const side = buddyLayerSide(layer)
  if (side)
    classes.push(`ctxa-buddy__layer--${side}`)
  if (layer.role === 'eye' && gestures.value.eyes)
    classes.push(`ctxa-buddy__eyes--${gestures.value.eyes}`)
  if (layer.role === 'eye' && side === wallSide.value && gestures.value.wink)
    classes.push(`ctxa-buddy__eyes--${gestures.value.wink}`)
  if (isHandLike(layer)) {
    classes.push('ctxa-buddy__layer--hand-like')
    if (side && side === wallSide.value)
      classes.push('ctxa-buddy__layer--tucked')
    if (gestures.value.hands)
      classes.push(`ctxa-buddy__hands--${gestures.value.hands}`)
    if (side && side === waveSide.value && gestures.value.wave)
      classes.push(`ctxa-buddy__hands--${gestures.value.wave}`)
  }
  if (layer.role === 'ear' && gestures.value.ears)
    classes.push(`ctxa-buddy__ears--${gestures.value.ears}`)
  if (layer.role === 'eyewear' && gestures.value.eyewear)
    classes.push(`ctxa-buddy__eyewear--${gestures.value.eyewear}`)
  return classes
}

function layerStyle(layer: BuddyLayer) {
  const style: Record<string, string> = { transformOrigin: `${percent(layer.pivot.x)} ${percent(layer.pivot.y)}` }
  const wave = props.bundle?.entrance.wave
  if (wave && isHandLike(layer) && buddyLayerSide(layer) === waveSide.value) {
    style['--ctxa-wave-x'] = percent(wave.x)
    style['--ctxa-wave-y'] = percent(wave.y)
    style['--ctxa-wave-r'] = String(wave.r)
  }
  if (layer.role === 'ear')
    style['--ctxa-ear-r'] = String(layer.range[0] * (layer.side === 'left' ? 1 : -1))
  if (layer.role === 'eyewear') {
    style['--ctxa-slide-x'] = percent(layer.slide.x)
    style['--ctxa-slide-y'] = percent(layer.slide.y)
  }
  return style
}

/** Eyes sit in a wrapper that glances, so blinking and winking keep their own transform. */
function lookStyle(layer: BuddyLayer) {
  if (layer.role !== 'eye' || !layer.look || (!look.value.x && !look.value.y))
    return {}
  return { transform: `translate(${percent(layer.look.x * look.value.x)}, ${percent(layer.look.y * look.value.y)})` }
}

function onLayerLoad(layer: BuddyLayer) {
  if (failed.value || readyEmitted || !artLayers.value.includes(layer))
    return
  loadedLayers.add(layer)
  if (props.waitForLayers ? artLayers.value.every(item => loadedLayers.has(item)) : layer.role === 'body') {
    readyEmitted = true
    emit('ready')
  }
}

function blink() {
  play('eyes', 'blink', 240)
}

/** A blink later in the same action; a newer tap cancels it with the rest of the action. */
function laterBlink(ms: number) {
  later(blink, ms)
}

/** Looks toward a direction (x, y in -1..1), blinks halfway through and looks back after `hold` ms. */
function glance(x: number, y: number, hold = 700) {
  look.value = { x, y }
  laterBlink(Math.round(hold * 0.55))
  later(() => {
    look.value = { x: 0, y: 0 }
  }, hold)
}

function twitchEars() {
  if (has('ear'))
    play('ears', 'twitch', 640)
}

/** The ears lag the landing of the body by a beat. */
function settleEars() {
  if (has('ear'))
    play('ears', 'settle', 840)
}

/** Pushes the eyewear up and back; a quiet push leaves the blinking to the caller. */
function pushEyewear(quiet = false) {
  if (!has('eyewear'))
    return false
  play('eyewear', 'push', 1500)
  if (!quiet) {
    laterBlink(560)
    laterBlink(860)
  }
  return true
}

/** The inner hand waves twice with its silhouette. */
function wave() {
  if (!waveSide.value || !props.bundle?.layers.some(layer => layer.role === 'hand' && layer.side === waveSide.value))
    return false
  play('wave', 'wave', 1200)
  return true
}

/** The wall-side eye winks. */
function wink() {
  if (wallSide.value)
    play('wink', 'wink', 620)
}

/** Cancels every running and pending gesture, e.g. when the page is hidden. */
function stop() {
  takeGestures()
  clearTimers()
  hearts.value = []
}

defineExpose({ blink, glance, twitchEars, settleEars, pushEyewear, wave, wink, stop })

function heart(x: number, y: number, delay = 0) {
  const id = ++heartId
  hearts.value = [...hearts.value, { id, x, y, delay }]
  later(() => {
    hearts.value = hearts.value.filter(item => item.id !== id)
  }, 1200 + delay, heartTimers)
}

/** One action at a time: an idle tick that finds a gesture still playing lets it finish. */
function busy() {
  return Object.values(gestures.value).some(Boolean) || Boolean(look.value.x || look.value.y)
}

function playIdle(action: BuddyIdleAction) {
  switch (action) {
    case 'blink':
      blink()
      if (Math.random() < 0.24)
        laterBlink(300) // an occasional double blink
      break
    case 'glance':
      glance(Math.random() < 0.5 ? -1 : 1, -0.4)
      break
    case 'ear-twitch':
      twitchEars()
      break
    case 'eyewear-push':
      pushEyewear()
      break
    case 'wave':
      wave()
      break
  }
}

function idleAction() {
  if (capabilities.value && !busy())
    playIdle(pickBuddyIdleAction(Math.random(), capabilities.value))
}

function playTap(action: BuddyTapAction) {
  switch (action) {
    case 'hand-arcs':
      emit('waved')
      break
    case 'wink':
      later(wink, 300)
      break
    default:
      playIdle(action)
  }
}

function scheduleIdle() {
  clearTimeout(idleTimer)
  if (!props.active || !props.bundle || failed.value)
    return
  idleTimer = setTimeout(() => {
    idleAction()
    scheduleIdle()
  }, nextBuddyIdleDelay(Math.random()))
}

function onTap(zone: BuddyTapZone) {
  if (!props.bundle || !props.active || failed.value)
    return
  const reaction = tracker.tap(zone, Date.now())
  takeGestures()
  if (reaction === 'head') {
    play('rig', `pat-${lean()}`, 700)
    play('eyes', 'squint', 760)
    heart(50, 22)
  }
  else if (reaction === 'body') {
    play('rig', 'poke', 900)
    heart(50, 62)
  }
  else {
    play('rig', `combo-${lean()}`, 1100)
    play('eyes', 'squint-long', 960)
    if (hasHands())
      play('hands', 'flip', 1040)
    heart(42, 40)
    heart(58, 34, 120)
    heart(50, 26, 240)
  }
  if (capabilities.value)
    resolveBuddyTapActions(reaction, capabilities.value).forEach(playTap)
  emit('react', reaction)
  scheduleIdle() // taps push the next idle gesture back
}

function onLayerError(layer: BuddyLayer) {
  if (failed.value || !artLayers.value.includes(layer))
    return
  failed.value = true
  clearTimeout(idleTimer)
  clearTimers()
  emit('failed')
}

// Becoming active only starts the idle rhythm, so an entrance gesture (the greeting wave) that is
// still playing when the peek settles finishes undisturbed. Becoming inactive stops everything.
watch(() => props.active, (active) => {
  if (!active)
    stop()
  scheduleIdle()
}, { immediate: true })
watch(() => props.bundle, () => {
  stop()
  scheduleIdle()
})
watch(() => props.bundle, () => {
  failed.value = false
  loadedLayers.clear()
  readyEmitted = false
}, { flush: 'sync' })

onUnmounted(() => {
  clearTimeout(idleTimer)
  clearTimers()
})
</script>

<template>
  <view
    v-if="bundle && !failed"
    class="ctxa-buddy"
    :class="{ 'ctxa-buddy--framed': framed }"
    :style="{ width: `${size}px`, height: `${size}px`, background: framed ? `var(--ctxa-buddy-stage, ${bundle.background})` : 'transparent' }"
  >
    <view class="ctxa-buddy__stage">
      <view class="ctxa-buddy__rig" :class="gestures.rig ? `ctxa-buddy__rig--${gestures.rig}` : ''">
        <template v-for="layer in shownLayers" :key="layer.url">
          <view
            v-if="layer.role === 'silhouette'"
            class="ctxa-buddy__layer"
            :class="layerClass(layer)"
            :style="layerStyle(layer)"
          >
            <image
              class="ctxa-buddy__layer ctxa-buddy__silhouette"
              :class="`ctxa-buddy__silhouette--${layer.variant}`"
              :src="layer.url"
              mode="scaleToFill"
            />
          </view>
          <view
            v-else-if="layer.role === 'eye'"
            class="ctxa-buddy__layer ctxa-buddy__look"
            :style="lookStyle(layer)"
          >
            <image
              class="ctxa-buddy__layer"
              :class="layerClass(layer)"
              :style="layerStyle(layer)"
              :src="layer.url"
              mode="scaleToFill"
              @load="onLayerLoad(layer)"
              @error="onLayerError(layer)"
            />
          </view>
          <image
            v-else
            class="ctxa-buddy__layer"
            :class="layerClass(layer)"
            :style="layerStyle(layer)"
            :src="layer.url"
            mode="scaleToFill"
            @load="onLayerLoad(layer)"
            @error="onLayerError(layer)"
          />
        </template>
      </view>
    </view>
    <view
      v-for="item in hearts"
      :key="item.id"
      class="ctxa-buddy__heart"
      :style="{ left: `${item.x}%`, top: `${item.y}%`, animationDelay: `${item.delay}ms` }"
    >
      <view class="ctxa-buddy__heart-icon i-hugeicons-favourite" />
    </view>
    <template v-if="interactive">
      <view class="ctxa-buddy__zone ctxa-buddy__zone--head" role="button" :aria-label="`轻点${label}的头`" @tap="onTap('head')" />
      <view class="ctxa-buddy__zone ctxa-buddy__zone--body" role="button" :aria-label="`轻点${label}`" @tap="onTap('body')" />
    </template>
  </view>
</template>

<style scoped>
.ctxa-buddy {
  position: relative;
  overflow: hidden;
}

.ctxa-buddy--framed {
  border-radius: var(--ctxa-radius-md);
}

/* The wall-peek poses are solved for the unscaled canvas, so the stage keeps no overscan.
   All transforms pivot on the bottom edge and are declared here, not as utility classes. */
.ctxa-buddy__stage,
.ctxa-buddy__rig {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  transform-origin: 50% 100%;
}

.ctxa-buddy__layer {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

/* Light: a faint paper shadow offset down and right. Dark: a paper-coloured sticker rim. */
.ctxa-buddy__silhouette--shadow {
  opacity: 0.12;
  transform: translate(1.2%, 1.8%);
}

.ctxa-buddy__silhouette--rim {
  opacity: 0.94;
}

.ctxa-buddy__look {
  transition: transform 260ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

/* The grip paw on the wall replaces this hand (and its outline). */
.ctxa-buddy__layer--tucked {
  visibility: hidden;
}

.ctxa-buddy__rig--poke { animation: ctxa-buddy-poke 900ms linear; }
.ctxa-buddy__rig--pat-lean-left { animation: ctxa-buddy-pat-lean-left 700ms linear; }
.ctxa-buddy__rig--pat-lean-right { animation: ctxa-buddy-pat-lean-right 700ms linear; }
.ctxa-buddy__rig--combo-lean-left { animation: ctxa-buddy-combo-lean-left 1100ms linear; }
.ctxa-buddy__rig--combo-lean-right { animation: ctxa-buddy-combo-lean-right 1100ms linear; }
.ctxa-buddy__eyes--blink { animation: ctxa-buddy-blink 240ms ease-in-out; }
.ctxa-buddy__eyes--squint { animation: ctxa-buddy-squint 760ms ease-in-out; }
.ctxa-buddy__eyes--squint-long { animation: ctxa-buddy-squint-long 960ms ease-in-out; }
/* Overlapping action: the right hand leads, the left follows a beat later. */
.ctxa-buddy__hands--flip { animation: ctxa-buddy-hand-flip 900ms linear both; }
.ctxa-buddy__hands--flip.ctxa-buddy__layer--left { animation-delay: 140ms; }
.ctxa-buddy__hands--wave { animation: ctxa-buddy-hand-wave 1200ms ease-in-out both; }
.ctxa-buddy__eyes--wink { animation: ctxa-buddy-wink 620ms ease-in-out both; }
.ctxa-buddy__ears--twitch { animation: ctxa-buddy-ear-twitch 560ms cubic-bezier(0.3, 0.7, 0.4, 1) both; }
.ctxa-buddy__ears--twitch.ctxa-buddy__layer--right { animation-delay: 70ms; }
.ctxa-buddy__ears--settle { animation: ctxa-buddy-ear-settle 760ms ease-out both; }
.ctxa-buddy__ears--settle.ctxa-buddy__layer--right { animation-delay: 60ms; }
.ctxa-buddy__eyewear--push { animation: ctxa-buddy-eyewear-push 1500ms cubic-bezier(0.3, 0.8, 0.3, 1) both; }

.ctxa-buddy__heart {
  position: absolute;
  width: 26px;
  height: 26px;
  margin: -13px 0 0 -13px;
  opacity: 0;
  pointer-events: none;
  animation: ctxa-buddy-heart 1100ms ease-out both;
}

.ctxa-buddy__heart-icon {
  width: 26px;
  height: 26px;
  color: var(--ctxa-brand-primary);
}

.ctxa-buddy__zone {
  position: absolute;
  left: 0;
  width: 100%;
  height: 50%;
}

.ctxa-buddy__zone--head { top: 0; }
.ctxa-buddy__zone--body { top: 50%; }

/* Springs sampled at fixed stops: squash anchored on the bottom edge with one soft rebound. */
@keyframes ctxa-buddy-poke {
  0% { transform: scale(1.048, 0.92); }
  6% { transform: scale(1.0283, 0.9528); }
  12% { transform: scale(0.9995, 1.0008); }
  20% { transform: scale(0.987, 1.0216); }
  30% { transform: scale(0.9988, 1.002); }
  42% { transform: scale(1.0029, 0.9951); }
  55% { transform: scale(0.9991, 1.0015); }
  100% { transform: scale(1, 1); }
}

@keyframes ctxa-buddy-pat-lean-left {
  0% { transform: rotate(0deg) scale(1.021, 0.965); }
  6% { transform: rotate(-0.8deg) scale(1.0154, 0.9744); }
  12% { transform: rotate(-1.01deg) scale(1.0048, 0.9919); }
  20% { transform: rotate(-0.9deg) scale(0.9956, 1.0074); }
  30% { transform: rotate(-0.58deg) scale(0.9956, 1.0074); }
  42% { transform: rotate(-0.28deg) scale(1.0006, 0.9989); }
  55% { transform: rotate(-0.11deg) scale(1.0012, 0.9981); }
  100% { transform: rotate(0deg) scale(1, 1); }
}

@keyframes ctxa-buddy-pat-lean-right {
  0% { transform: rotate(0deg) scale(1.021, 0.965); }
  6% { transform: rotate(0.8deg) scale(1.0154, 0.9744); }
  12% { transform: rotate(1.01deg) scale(1.0048, 0.9919); }
  20% { transform: rotate(0.9deg) scale(0.9956, 1.0074); }
  30% { transform: rotate(0.58deg) scale(0.9956, 1.0074); }
  42% { transform: rotate(0.28deg) scale(1.0006, 0.9989); }
  55% { transform: rotate(0.11deg) scale(1.0012, 0.9981); }
  100% { transform: rotate(0deg) scale(1, 1); }
}

@keyframes ctxa-buddy-combo-lean-left {
  0% { transform: rotate(0deg) scale(1.06, 0.9); }
  6% { transform: rotate(-2.9deg) scale(1.0271, 0.9548); }
  12% { transform: rotate(-2.77deg) scale(0.9894, 1.0176); }
  20% { transform: rotate(-1.63deg) scale(0.989, 1.0183); }
  30% { transform: rotate(-0.59deg) scale(1.0043, 0.9928); }
  42% { transform: rotate(-0.11deg) scale(0.9996, 1.0006); }
  100% { transform: rotate(0deg) scale(1, 1); }
}

@keyframes ctxa-buddy-combo-lean-right {
  0% { transform: rotate(0deg) scale(1.06, 0.9); }
  6% { transform: rotate(2.9deg) scale(1.0271, 0.9548); }
  12% { transform: rotate(2.77deg) scale(0.9894, 1.0176); }
  20% { transform: rotate(1.63deg) scale(0.989, 1.0183); }
  30% { transform: rotate(0.59deg) scale(1.0043, 0.9928); }
  42% { transform: rotate(0.11deg) scale(0.9996, 1.0006); }
  100% { transform: rotate(0deg) scale(1, 1); }
}

@keyframes ctxa-buddy-blink {
  0%, 100% { transform: scaleY(1); }
  35%, 55% { transform: scaleY(0.08); }
}

@keyframes ctxa-buddy-squint {
  0%, 100% { transform: scaleY(1); }
  15%, 80% { transform: scaleY(0.32); }
}

@keyframes ctxa-buddy-squint-long {
  0%, 100% { transform: scaleY(1); }
  12%, 85% { transform: scaleY(0.32); }
}

/* Layers are full canvas, so percentage translation is canvas-relative. */
@keyframes ctxa-buddy-hand-flip {
  0%, 100% { transform: translateY(0); }
  6% { transform: translateY(-3.85%); }
  12% { transform: translateY(-2.42%); }
  20% { transform: translateY(0.33%); }
  30% { transform: translateY(0.54%); }
  42% { transform: translateY(-0.15%); }
}

/* The greeting wave (ADR 0040 §2): the paw lifts to the wave offset of the bundle and swings twice. */
@keyframes ctxa-buddy-hand-wave {
  0% { transform: translate(0, 0) rotate(0deg); }
  18% { transform: translate(var(--ctxa-wave-x), var(--ctxa-wave-y)) rotate(calc(var(--ctxa-wave-r) * -1deg)); }
  33% { transform: translate(var(--ctxa-wave-x), var(--ctxa-wave-y)) rotate(calc(var(--ctxa-wave-r) * 1deg)); }
  48% { transform: translate(var(--ctxa-wave-x), var(--ctxa-wave-y)) rotate(calc(var(--ctxa-wave-r) * -1deg)); }
  63% { transform: translate(var(--ctxa-wave-x), var(--ctxa-wave-y)) rotate(calc(var(--ctxa-wave-r) * 1deg)); }
  80% { transform: translate(var(--ctxa-wave-x), var(--ctxa-wave-y)) rotate(0deg); }
  100% { transform: translate(0, 0) rotate(0deg); }
}

@keyframes ctxa-buddy-wink {
  0%, 100% { transform: scaleY(1); }
  18%, 68% { transform: scaleY(0.1); }
}

@keyframes ctxa-buddy-ear-twitch {
  0% { transform: rotate(0deg); }
  16% { transform: rotate(calc(var(--ctxa-ear-r) * -1deg)); }
  38% { transform: rotate(calc(var(--ctxa-ear-r) * 0.42deg)); }
  62% { transform: rotate(calc(var(--ctxa-ear-r) * -0.14deg)); }
  100% { transform: rotate(0deg); }
}

@keyframes ctxa-buddy-ear-settle {
  0% { transform: rotate(0deg); }
  22% { transform: rotate(calc(var(--ctxa-ear-r) * 0.7deg)); }
  48% { transform: rotate(calc(var(--ctxa-ear-r) * -0.28deg)); }
  72% { transform: rotate(calc(var(--ctxa-ear-r) * 0.08deg)); }
  100% { transform: rotate(0deg); }
}

@keyframes ctxa-buddy-eyewear-push {
  0% { transform: translate(0, 0); }
  17% { transform: translate(calc(var(--ctxa-slide-x) * 1.06), calc(var(--ctxa-slide-y) * 1.06)); }
  24%, 76% { transform: translate(var(--ctxa-slide-x), var(--ctxa-slide-y)); }
  90% { transform: translate(calc(var(--ctxa-slide-x) * -0.04), calc(var(--ctxa-slide-y) * -0.04)); }
  100% { transform: translate(0, 0); }
}

@keyframes ctxa-buddy-heart {
  0% { opacity: 0; transform: translateY(6px) scale(0.6); }
  15% { opacity: 1; transform: translateY(0) scale(1.1); }
  30% { transform: translateY(-8px) scale(1); }
  100% { opacity: 0; transform: translateY(-54px) scale(0.9); }
}

@media (prefers-reduced-motion: reduce) {
  .ctxa-buddy__stage,
  .ctxa-buddy__rig,
  .ctxa-buddy__layer {
    animation: none;
  }

  /* A glance would only jump the eyes aside, so under reduced motion they keep looking ahead. */
  .ctxa-buddy__look {
    transition: none;
    transform: none !important;
  }

  .ctxa-buddy__heart {
    display: none;
  }
}
</style>
