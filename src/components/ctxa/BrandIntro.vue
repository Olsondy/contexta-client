<script lang="ts">
import type { ResolvedTheme } from '@/stores/preferences'
import { getThemeColors } from '@/adapters/theme'
import { useNativeTabBarOverlay } from '@/composables/useNativeTabBar'
import { finishBrandIntro } from '@/services/brand-intro'
import { createBrandIntroCompletion } from '@/services/brand-intro-completion'
import { createBrandIntroHold } from '@/services/brand-intro-hold'
import { fontReadiness } from '@/services/font-readiness'
import { usePreferenceStore } from '@/stores/preferences'

let BRAND_INTRO_DURATION_MS = 2600

// #ifdef H5
BRAND_INTRO_DURATION_MS = 1280
// #endif

// The intro holds on its resting lockup while fonts (issue #67) or the startup gate are still
// loading. Mini program: the lockup rests between 600 and 1700 ms. H5: the mark and wordmark rest
// between about 360 and 920 ms. The margin keeps a late startup timer from freezing mid exit.
let BRAND_INTRO_HOLD_AT_MS = 1200

// #ifdef H5
BRAND_INTRO_HOLD_AT_MS = 840
// #endif

let brandIntroStartedAt: number | undefined
let brandIntroCompleted = false
let brandIntroTheme: ResolvedTheme | undefined
</script>

<script setup lang="ts">
const props = withDefaults(defineProps<{
  enabled?: boolean
  /** The startup gate is still reading; the intro holds instead of handing over to a loading page. */
  waiting?: boolean
  /**
   * The User Agreement consent sits over the resting lockup (ADR 0041): the intro stays without a
   * cap, the lockup rises to leave the lower half to the consent card, and it leaves once answered.
   */
  parked?: boolean
}>(), {
  enabled: false,
  waiting: false,
  parked: false,
})

const preferences = usePreferenceStore()

function allowsBrandIntroMotion() {
  let allowed = true

  // #ifdef H5
  if (typeof window !== 'undefined')
    allowed = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // #endif

  return allowed
}

const motionAllowed = allowsBrandIntroMotion()
const visible = ref(motionAllowed && props.enabled && !brandIntroCompleted)
useNativeTabBarOverlay(() => visible.value)

// Keep the opening palette stable even if the system theme changes mid-sequence.
if (visible.value)
  brandIntroTheme ??= preferences.resolvedTheme.value
const introTheme = brandIntroTheme ?? preferences.resolvedTheme.value
const introColors = getThemeColors(introTheme)
const animationStyle = ref<Record<string, string>>({
  '--ctxa-brand-intro-canvas': introColors.bgColor,
  '--ctxa-brand-intro-ink': introColors.inkColor,
  '--ctxa-brand-intro-title': introColors.accentColor,
  '--ctxa-brand-intro-secondary': introColors.inkSecondaryColor,
  '--ctxa-brand-intro-line': introColors.lineColor,
  '--ctxa-brand-intro-accent': introColors.accentStrongColor,
})

// #ifdef H5
const standardMarkSource = computed(() => (
  introTheme === 'light'
    ? '/static/contexta-mark-context-lens-ink.svg'
    : '/static/contexta-mark-context-lens.svg'
))
// #endif

let completionTimer: ReturnType<typeof setTimeout> | undefined
const held = ref(false)
let holdTimer: ReturnType<typeof setTimeout> | undefined
let fontsSettled = () => true

// #ifdef MP-WEIXIN
// Only the mini program downloads runtime fonts during the intro.
fontsSettled = fontReadiness.isSettled
// #endif

const hold = createBrandIntroHold({
  fontsSettled: () => fontsSettled(),
  whenFontsSettled: fontReadiness.whenSettled,
  gateWaiting: () => props.waiting,
  parked: () => props.parked,
  onHold() {
    held.value = true
    // #ifdef MP-WEIXIN
    completion.hold()
    // #endif
    // #ifdef H5
    clearTimeout(completionTimer)
    // #endif
  },
  onRelease() {
    held.value = false
    const remaining = BRAND_INTRO_DURATION_MS - BRAND_INTRO_HOLD_AT_MS
    // #ifdef MP-WEIXIN
    completion.resume(remaining)
    // #endif
    // #ifdef H5
    completionTimer = setTimeout(completeIntro, remaining)
    // #endif
  },
})
watch(() => [props.waiting, props.parked], () => hold.update())

// Once the consent has shown, the intro stays under the dialog layer, including while the card
// closes. The lockup never moves: the bottom card leaves the centred lockup clear.
const raised = ref(visible.value && props.parked)
watch(() => props.parked, (parked) => {
  if (parked && visible.value)
    raised.value = true
})

// Consent needed after the intro has gone (a later page, or a revision found on returning): the
// same resting lockup, still, in the current theme.
const restingStyle = computed(() => {
  const colors = getThemeColors(preferences.resolvedTheme.value)
  return {
    '--ctxa-brand-intro-canvas': colors.bgColor,
    '--ctxa-brand-intro-title': colors.accentColor,
    '--ctxa-brand-intro-secondary': colors.inkSecondaryColor,
  }
})

// #ifdef MP-WEIXIN
const completion = createBrandIntroCompletion(completeIntro)
onHide(() => completion.hide())
onShow(() => completion.show())
// #endif

function onCurtainAnimationEnd(event: { target: { id?: string } }) {
  // #ifdef MP-WEIXIN
  completion.animationEnd(event.target.id)
  // #endif
}

function completeIntro() {
  brandIntroCompleted = true
  visible.value = false
  finishBrandIntro()
}

onMounted(() => {
  if (!props.enabled)
    return

  if (!motionAllowed) {
    completeIntro()
    return
  }

  const now = Date.now()
  brandIntroStartedAt ??= now

  const elapsed = Math.max(0, now - brandIntroStartedAt)
  const remaining = BRAND_INTRO_DURATION_MS - elapsed
  // #ifdef H5
  if (remaining <= 0) {
    completeIntro()
    return
  }
  // #endif

  animationStyle.value = {
    ...animationStyle.value,
    '--ctxa-brand-intro-offset': `${0 - elapsed}ms`,
  }
  // #ifdef MP-WEIXIN
  completion.start(remaining)
  // #endif
  // #ifdef H5
  completionTimer = setTimeout(completeIntro, remaining)
  // #endif
  if (elapsed < BRAND_INTRO_HOLD_AT_MS) {
    holdTimer = setTimeout(() => {
      holdTimer = undefined
      hold.reachHoldPoint()
    }, BRAND_INTRO_HOLD_AT_MS - elapsed)
  }
})

onUnmounted(() => {
  // #ifdef MP-WEIXIN
  completion.dispose()
  // #endif
  hold.dispose()
  if (holdTimer)
    clearTimeout(holdTimer)
  if (completionTimer)
    clearTimeout(completionTimer)
})
</script>

<template>
  <view
    v-if="visible"
    id="ctxa-brand-curtain"
    class="brand-intro"
    :class="[`brand-intro--${introTheme}`, { 'brand-intro--held': held, 'brand-intro--raised': raised }]"
    :style="animationStyle"
    aria-hidden="true"
    @animationend="onCurtainAnimationEnd"
  >
    <!-- #ifdef H5 -->
    <view class="brand-intro__veil" />
    <view class="brand-intro__loading-lockup">
      <image
        class="brand-intro__loading-mark"
        :src="standardMarkSource"
        mode="aspectFit"
      />
      <text class="brand-intro__wordmark">
        Contexta
      </text>
      <view class="brand-intro__loading-track">
        <view class="brand-intro__loading-progress" />
        <view class="brand-intro__loading-sweep" />
      </view>
    </view>
    <!-- #endif -->

    <!-- #ifdef MP-WEIXIN -->
    <view class="brand-intro__lockup">
      <view class="brand-intro__title-motion">
        <text class="brand-intro__title-ink">
          Contexta
        </text>
      </view>
      <view class="brand-intro__subtitle-motion">
        <text class="brand-intro__subtitle-ink">
          语境助手
        </text>
      </view>
      <view class="brand-intro__hold-dots" :class="{ 'brand-intro__hold-dots--visible': held && !parked }">
        <view class="brand-intro__hold-dot brand-intro__hold-dot--1" />
        <view class="brand-intro__hold-dot brand-intro__hold-dot--2" />
        <view class="brand-intro__hold-dot brand-intro__hold-dot--3" />
        <view class="brand-intro__hold-dot brand-intro__hold-dot--4" />
      </view>
    </view>
    <!-- #endif -->
  </view>
  <!-- #ifdef MP-WEIXIN -->
  <view
    v-if="!visible && parked"
    class="brand-intro brand-intro--raised brand-intro--resting"
    :style="restingStyle"
    aria-hidden="true"
  >
    <view class="brand-intro__lockup">
      <text class="brand-intro__title-motion brand-intro__title-ink">
        Contexta
      </text>
      <text class="brand-intro__subtitle-motion brand-intro__subtitle-ink">
        语境助手
      </text>
    </view>
  </view>
  <!-- #endif -->
</template>

<style scoped>
.brand-intro {
  --ctxa-brand-intro-offset: 0ms;

  position: fixed;
  z-index: 1000;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  pointer-events: auto;
}

/* scoped: state class set from script; under the consent dialog layer (z-index 60), still over the page header. */
.brand-intro--raised {
  z-index: 50;
}

/* #ifdef MP-WEIXIN */
.brand-intro {
  background: var(--ctxa-brand-intro-canvas);
  color: var(--ctxa-brand-intro-ink);
  animation: ctxa-brand-slide-curtain 2600ms linear both;
  animation-delay: var(--ctxa-brand-intro-offset);
}

.brand-intro__lockup {
  position: absolute;
  top: 50%;
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  flex-direction: column;
  transform: translateY(-50%);
}

.brand-intro--resting,
.brand-intro--resting .brand-intro__title-motion,
.brand-intro--resting .brand-intro__subtitle-motion,
.brand-intro--resting .brand-intro__title-ink,
.brand-intro--resting .brand-intro__subtitle-ink {
  animation: none;
}

.brand-intro__title-motion,
.brand-intro__subtitle-motion {
  display: block;
  white-space: nowrap;
  will-change: transform;
  animation-delay: var(--ctxa-brand-intro-offset);
  animation-fill-mode: both;
}

.brand-intro__title-motion {
  font-family: 'Ctxa Intro Latin', Jaldi, sans-serif;
  font-size: 38px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.14em;
  padding-left: 0.14em;
  animation-name: ctxa-brand-slide-title;
  animation-duration: 2600ms;
}

.brand-intro__subtitle-motion {
  margin-top: 10px;
  font-family: 'Ctxa Intro CJK', 'Tsanger YuYang', 'PingFang SC', sans-serif;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: 0.24em;
  padding-left: 0.24em;
  animation-name: ctxa-brand-slide-subtitle;
  animation-duration: 2600ms;
}

.brand-intro__subtitle-ink {
  color: var(--ctxa-brand-intro-secondary);
}

.brand-intro__title-ink,
.brand-intro__subtitle-ink {
  display: block;
  animation-duration: 2600ms;
  animation-delay: var(--ctxa-brand-intro-offset);
  animation-fill-mode: both;
  will-change: opacity;
}

.brand-intro__title-ink {
  color: var(--ctxa-brand-intro-title);
  animation-name: ctxa-brand-title-opacity;
}

.brand-intro__subtitle-ink {
  animation-name: ctxa-brand-subtitle-opacity;
}

/* Fonts still loading: freeze the whole sequence on the resting lockup. */
.brand-intro--held,
.brand-intro--held .brand-intro__lockup,
.brand-intro--held .brand-intro__title-motion,
.brand-intro--held .brand-intro__subtitle-motion,
.brand-intro--held .brand-intro__title-ink,
.brand-intro--held .brand-intro__subtitle-ink {
  animation-play-state: paused;
}

.brand-intro__hold-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 12px;
  margin-top: 20px;
  opacity: 0;
  transition: opacity 240ms ease;
}

.brand-intro__hold-dots--visible {
  opacity: 1;
}

.brand-intro__hold-dot {
  border-radius: 999px;
  background: var(--ctxa-brand-intro-title);
  opacity: 0.25;
  transform: scale(0.86);
}

.brand-intro__hold-dot--1 {
  width: 4px;
  height: 4px;
}

.brand-intro__hold-dot--2 {
  width: 5px;
  height: 5px;
}

.brand-intro__hold-dot--3 {
  width: 6px;
  height: 6px;
}

.brand-intro__hold-dot--4 {
  width: 7px;
  height: 7px;
}

.brand-intro__hold-dots--visible .brand-intro__hold-dot {
  animation-name: ctxa-brand-hold-dot;
  animation-duration: 1440ms;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

.brand-intro__hold-dots--visible .brand-intro__hold-dot--1 {
  animation-delay: 0ms;
}

.brand-intro__hold-dots--visible .brand-intro__hold-dot--2 {
  animation-delay: 180ms;
}

.brand-intro__hold-dots--visible .brand-intro__hold-dot--3 {
  animation-delay: 360ms;
}

.brand-intro__hold-dots--visible .brand-intro__hold-dot--4 {
  animation-delay: 540ms;
}

@keyframes ctxa-brand-hold-dot {
  0%,
  70%,
  100% {
    opacity: 0.25;
    transform: scale(0.86);
  }

  35% {
    opacity: 0.95;
    transform: scale(1.06);
  }
}

@keyframes ctxa-brand-slide-curtain {
  0%,
  92.3% {
    opacity: 1;
  }

  100% {
    opacity: 0;
  }
}

@keyframes ctxa-brand-slide-title {
  0%,
  3.46% {
    transform: translate3d(0, 10px, 0);
    animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }

  15.38%,
  65.38% {
    transform: translate3d(0, 0, 0);
  }

  70% {
    transform: translate3d(-12px, 0, 0);
    animation-timing-function: cubic-bezier(0.55, 0, 1, 1);
  }

  93.08%,
  100% {
    transform: translate3d(325px, 0, 0);
  }
}

@keyframes ctxa-brand-title-opacity {
  0%,
  3.46% {
    opacity: 0;
  }

  15.38%,
  73.85% {
    opacity: 1;
  }

  94.23%,
  100% {
    opacity: 0;
  }
}

@keyframes ctxa-brand-slide-subtitle {
  0%,
  11.54% {
    transform: translate3d(0, 8px, 0);
    animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }

  23.08%,
  66.92% {
    transform: translate3d(0, 0, 0);
  }

  71.92% {
    transform: translate3d(-8px, 0, 0);
    animation-timing-function: cubic-bezier(0.55, 0, 1, 1);
  }

  96.15%,
  100% {
    transform: translate3d(325px, 0, 0);
  }
}

@keyframes ctxa-brand-subtitle-opacity {
  0%,
  11.54% {
    opacity: 0;
  }

  23.08%,
  75.77% {
    opacity: 0.9;
  }

  96.15%,
  100% {
    opacity: 0;
  }
}
/* #endif */

/* #ifdef H5 */
.brand-intro {
  right: auto;
  bottom: 20px;
  left: 50%;
  width: 100%;
  max-width: 440px;
  border-radius: var(--ctxa-radius-xl);
  transform: translateX(-50%);
}

.brand-intro__veil {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: var(--ctxa-brand-intro-canvas);
  animation: ctxa-brand-loading-veil 1280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: var(--ctxa-brand-intro-offset);
  will-change: opacity;
}

.brand-intro__loading-lockup {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  flex-direction: column;
  transform: translate3d(-50%, -50%, 0);
}

.brand-intro__loading-mark {
  width: 92px;
  height: 92px;
  transform-origin: center;
  animation: ctxa-brand-loading-mark 1280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: var(--ctxa-brand-intro-offset);
  will-change: opacity, transform;
}

.brand-intro__wordmark {
  margin-top: 20px;
  color: var(--ctxa-brand-intro-ink);
  font-family: var(--ctxa-font-brand);
  font-size: 32px;
  font-weight: 700;
  letter-spacing: var(--ctxa-brand-title-tracking);
  line-height: 1;
  text-indent: var(--ctxa-brand-title-tracking);
  white-space: nowrap;
  animation: ctxa-brand-loading-wordmark 1280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: var(--ctxa-brand-intro-offset);
  will-change: opacity, transform;
}

.brand-intro__loading-track {
  width: 56px;
  height: 2px;
  overflow: hidden;
  margin-top: 24px;
  border-radius: var(--ctxa-radius-round);
  background: var(--ctxa-brand-intro-line);
}

.brand-intro__loading-progress {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--ctxa-brand-intro-accent);
  transform: scaleX(0);
  transform-origin: left center;
  animation: ctxa-brand-loading-progress 1280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  animation-delay: var(--ctxa-brand-intro-offset);
  will-change: opacity, transform;
}

@keyframes ctxa-brand-loading-veil {
  0% {
    opacity: 1;
  }

  82% {
    opacity: 1;
  }

  100% {
    opacity: 0;
  }
}

@keyframes ctxa-brand-loading-mark {
  0% {
    opacity: 0;
    transform: rotate(-12deg) scale(0.82);
  }

  28%,
  72% {
    opacity: 1;
    transform: rotate(0) scale(1);
  }

  100% {
    opacity: 0;
    transform: rotate(4deg) scale(1.04);
  }
}

@keyframes ctxa-brand-loading-wordmark {
  0%,
  16% {
    opacity: 0;
    transform: translate3d(0, 5px, 0);
  }

  32%,
  72% {
    opacity: 1;
    transform: none;
  }

  100% {
    opacity: 0;
    transform: translate3d(0, -2px, 0);
  }
}

@keyframes ctxa-brand-loading-progress {
  0%,
  18% {
    opacity: 0;
    transform: scaleX(0);
  }

  30% {
    opacity: 1;
  }

  80% {
    opacity: 1;
    transform: scaleX(1);
  }

  100% {
    opacity: 0;
    transform: scaleX(1);
  }
}

/* Still loading: freeze on the resting lockup; a short segment sweeps the track instead of the bar. */
.brand-intro--held .brand-intro__veil,
.brand-intro--held .brand-intro__loading-mark,
.brand-intro--held .brand-intro__wordmark,
.brand-intro--held .brand-intro__loading-progress {
  animation-play-state: paused;
}

.brand-intro__loading-track {
  position: relative;
}

.brand-intro--held .brand-intro__loading-progress {
  visibility: hidden;
}

.brand-intro__loading-sweep {
  position: absolute;
  top: 0;
  left: 0;
  display: none;
  width: 40%;
  height: 100%;
  border-radius: inherit;
  background: var(--ctxa-brand-intro-accent);
}

.brand-intro--held .brand-intro__loading-sweep {
  display: block;
  animation: ctxa-brand-loading-sweep 1100ms cubic-bezier(0.65, 0, 0.35, 1) infinite;
}

@keyframes ctxa-brand-loading-sweep {
  0% {
    transform: translateX(-100%);
  }

  100% {
    transform: translateX(250%);
  }
}

@media (max-width: 480px) {
  .brand-intro {
    top: 0;
    bottom: 0;
    max-width: none;
    border-radius: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .brand-intro,
  .brand-intro__veil,
  .brand-intro__loading-mark,
  .brand-intro__wordmark,
  .brand-intro__loading-progress,
  .brand-intro__loading-sweep {
    animation: none;
  }
}
/* #endif */
</style>
