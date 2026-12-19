import type { BuddyBundle, BuddyLayer } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import { FIXTURE_BUDDY_MANIFEST, FIXTURE_EYEWEAR_BUDDY_MANIFEST } from '@/data/buddy/fixture'
import { buddyArtLayers, buddyLayerSide, parseBuddyManifest } from '@/domain/buddy/manifest'
import {
  buddyWallPeekCues,
  createBuddyTapTracker,
  nextBuddyIdleDelay,
  pickBuddyIdleAction,
  resolveBuddyMotionCapabilities,
  resolveBuddyPeekExit,
  resolveBuddyTapActions,
  resolveBuddyTilt,
  resolveBuddyWallPeekLayout,
} from '@/domain/buddy/motion'

const peekSource = readFileSync('src/components/ctxa/BuddyPeek.vue', 'utf8')
const buddySource = readFileSync('src/components/ctxa/Buddy.vue', 'utf8')
const resolve = (file: string) => `https://assets.example.test/${file}`
const timi = parseBuddyManifest(FIXTURE_BUDDY_MANIFEST, resolve)!
const shades = parseBuddyManifest(FIXTURE_EYEWEAR_BUDDY_MANIFEST, resolve)!

function compile(source: string) {
  const script = source.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
  return ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
}

const peekScript = compile(peekSource)
const buddyScript = compile(buddySource)
const cleanup: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup.splice(0).forEach(stop => stop())
  vi.useRealTimers()
})

const timerContext = {
  setTimeout: (run: () => void, ms?: number) => setTimeout(run, ms),
  clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
}

interface PeekProps {
  bundle: BuddyBundle | null
  size: number
  framed: boolean
  overlay: boolean
  overlayBottom: string
  leaveAfter?: number
  active: boolean
  interactive: boolean
  idle: boolean
  animate: boolean
  waitForLayers: boolean
}

function mountPeek(overrides: Partial<PeekProps> = {}, { reduced = false } = {}) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const props = reactive<PeekProps>({
    bundle: timi,
    size: 136,
    framed: false,
    overlay: false,
    overlayBottom: '0px',
    active: true,
    interactive: true,
    idle: true,
    animate: true,
    waitForLayers: false,
    ...overrides,
  })
  const theme = ref<'light' | 'dark'>('light')
  const emit = vi.fn()
  const player = {
    blink: vi.fn(),
    glance: vi.fn(),
    twitchEars: vi.fn(),
    settleEars: vi.fn(),
    pushEyewear: vi.fn(() => true),
    wave: vi.fn(() => true),
    wink: vi.fn(),
    stop: vi.fn(),
  }
  const api = scope.run(() => runInNewContext(
    `${peekScript}\n({ phase, frame, grip, headArcs, handArcs, gone, visible, silhouette, gripLayers, poseClass, stripStyle, layout, tappable, buddy, onReady, onFailed })`,
    {
      ref,
      computed,
      watch,
      onUnmounted: (stop: () => void) => cleanup.push(stop),
      buddyWallPeekCues,
      resolveBuddyPeekExit,
      resolveBuddyWallPeekLayout,
      usePreferenceStore: () => ({ resolvedTheme: theme }),
      defineProps: () => props,
      withDefaults: (value: unknown) => value,
      defineEmits: () => emit,
      window: { matchMedia: () => ({ matches: reduced }) },
      ...timerContext,
    },
  ))!
  api.buddy.value = player
  return { api, props, theme, emit, player }
}

function mountBuddy(bundle: BuddyBundle, active = false) {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const props = reactive({ bundle, size: 136, active, interactive: true, label: '伙伴', framed: false, waitForLayers: false, silhouette: 'rim' as const, wall: true })
  const emit = vi.fn()
  const api = scope.run(() => runInNewContext(
    `${buddyScript}\n({ shownLayers, layerClass, layerStyle, lookStyle, blink, glance, twitchEars, settleEars, wave, wink, pushEyewear, gestures, look, onTap })`,
    {
      ref,
      computed,
      watch,
      buddyArtLayers,
      buddyLayerSide,
      createBuddyTapTracker,
      nextBuddyIdleDelay,
      pickBuddyIdleAction,
      resolveBuddyMotionCapabilities,
      resolveBuddyTapActions,
      resolveBuddyTilt,
      defineProps: () => props,
      withDefaults: (value: unknown) => value,
      defineEmits: () => emit,
      defineExpose: () => {},
      onUnmounted: (stop: () => void) => cleanup.push(stop),
      Math,
      ...timerContext,
    },
  ))!
  return Object.assign(api, { props, emit })
}

const findLayer = (bundle: BuddyBundle, match: (layer: BuddyLayer) => boolean) => bundle.layers.find(match)!

describe('ctxaBuddyPeek wall peek', () => {
  it('sets the pose variables from the bundle on the motion layer', () => {
    const { api } = mountPeek()

    expect(api.layout.value.style).toMatchObject({
      '--ctxa-peek-crown-r': `${timi.entrance.poses.crown.r}deg`,
      '--ctxa-peek-settle-r': `${timi.entrance.poses.settle.r}deg`,
      '--ctxa-peek-rest-r': `${timi.entrance.poses.rest.r}deg`,
      '--ctxa-grip-r': `${timi.entrance.grip.r}deg`,
    })
    expect(peekSource).toContain(':style="{ ...layout.style,')
    for (const pose of ['hidden', 'crown', 'bob', 'split', 'overshoot', 'settle', 'rest'])
      expect(peekSource).toContain(`var(--ctxa-peek-${pose}-r)`)
  })

  it('advances through the four frames and settles at frame 3 after 3000 ms', () => {
    const { api, player } = mountPeek()

    expect(api.phase.value).toBe('waiting')
    api.onReady()
    expect(api.phase.value).toBe('entering')
    expect(api.poseClass.value).toBe('ctxa-buddy-peek__pose--enter')
    expect(api.frame.value).toBe(1)

    vi.advanceTimersByTime(380)
    expect(player.twitchEars).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(310)
    expect(api.frame.value).toBe(2)
    expect(api.grip.value).toBe('tucked')
    vi.advanceTimersByTime(190)
    expect(api.grip.value).toBe('reach')
    vi.advanceTimersByTime(200)
    expect(api.frame.value).toBe(3)
    vi.advanceTimersByTime(40)
    expect(player.glance).toHaveBeenCalledWith(-1, -0.2, 900)
    vi.advanceTimersByTime(460)
    expect(api.grip.value).toBe('hold')
    vi.advanceTimersByTime(370)
    expect(player.settleEars).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(20)
    expect(api.headArcs.value).toBe('pop')
    vi.advanceTimersByTime(450)
    expect(api.frame.value).toBe(4)
    expect(player.wave).toHaveBeenCalledOnce()
    expect(player.pushEyewear).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    expect(player.wink).toHaveBeenCalledOnce()
    expect(api.phase.value).toBe('entering')
    vi.advanceTimersByTime(300)
    expect(api.phase.value).toBe('settled')
    expect(api.poseClass.value).toBe('ctxa-buddy-peek__pose--rest')
  })

  it('pushes the eyewear quietly and winks later for an eyewear form', () => {
    const { api, player } = mountPeek({ bundle: shades })

    api.onReady()
    vi.advanceTimersByTime(2400)
    expect(player.pushEyewear).toHaveBeenCalledWith(true)
    vi.advanceTimersByTime(600)
    expect(player.wink).not.toHaveBeenCalled()
    vi.advanceTimersByTime(40)
    expect(player.wink).toHaveBeenCalledOnce()
  })

  it('glances toward the screen centre from the bottom-left corner too', () => {
    const { api, player } = mountPeek({ bundle: shades })

    api.onReady()
    vi.advanceTimersByTime(1120)
    expect(player.glance).toHaveBeenCalledWith(1, -0.2, 900)
    expect(api.layout.value.corner).toBe('left')
  })

  it('retreats in 700 ms with the grip pulled back, then is gone', () => {
    const { api, emit } = mountPeek({ leaveAfter: 6400, overlay: true, interactive: false })

    api.onReady()
    vi.advanceTimersByTime(5699)
    expect(api.phase.value).toBe('settled')
    vi.advanceTimersByTime(1)
    expect(api.phase.value).toBe('leaving')
    expect(api.poseClass.value).toBe('ctxa-buddy-peek__pose--exit')
    expect(api.grip.value).toBe('retract')
    vi.advanceTimersByTime(700)
    expect(api.gone.value).toBe(true)
    expect(api.visible.value).toBe(false)
    expect(emit).toHaveBeenCalledWith('left')
  })

  it('never takes taps as an overlay and keeps the 1.18x strip there', () => {
    const { api } = mountPeek({ overlay: true, overlayBottom: 'var(--session-dock-top)', size: 128 })

    expect(api.tappable.value).toBe(false)
    expect(api.stripStyle.value).toEqual({ height: '151px', bottom: 'var(--session-dock-top)' })
  })

  it('anchors unframed strips to the bottom at 1.18x and paints framed windows with the buddy stage', () => {
    expect(mountPeek({ size: 154 }).api.stripStyle.value).toEqual({ height: '182px' })
    expect(mountPeek({ framed: true, size: 208 }).api.stripStyle.value).toEqual({
      width: '208px',
      height: '208px',
      background: `var(--ctxa-buddy-stage, ${timi.background})`,
    })
    expect(peekSource).toContain('transform: translateZ(0);')
  })

  it('renders the grip paw with its own hand silhouette, swapping the variant with the theme', async () => {
    const { api, theme } = mountPeek()
    const urls = () => api.gripLayers.value.map((layer: BuddyLayer) => layer.url)

    expect(api.silhouette.value).toBe('shadow')
    expect(urls()).toEqual([resolve('silhouette-shadow-hand-right.svg'), resolve('hand-right.svg')])
    theme.value = 'dark'
    await nextTick()
    expect(api.silhouette.value).toBe('rim')
    expect(urls()).toEqual([resolve('silhouette-rim-hand-right.svg'), resolve('hand-right.svg')])
  })

  it('shows the static frame 3 under reduced motion for the same stay', () => {
    const { api, emit, player } = mountPeek({ leaveAfter: 6400 }, { reduced: true })

    api.onReady()
    expect(api.phase.value).toBe('settled')
    expect(api.frame.value).toBe(3)
    expect(api.grip.value).toBe('hold')
    expect(api.headArcs.value).toBe('shown')
    vi.advanceTimersByTime(3000)
    expect(player.wave).not.toHaveBeenCalled()
    vi.advanceTimersByTime(3400)
    expect(api.gone.value).toBe(true)
    expect(emit).toHaveBeenCalledWith('left')
  })

  it('settles still when reopened without animation or when the page hides mid-entrance', async () => {
    const reopened = mountPeek({ animate: false })
    reopened.api.onReady()
    expect(reopened.api.phase.value).toBe('settled')

    const { api, props, player } = mountPeek()
    api.onReady()
    vi.advanceTimersByTime(1000)
    props.active = false
    await nextTick()
    expect(api.phase.value).toBe('settled')
    expect(api.frame.value).toBe(3)
    vi.advanceTimersByTime(3000)
    expect(player.wave).not.toHaveBeenCalled()
  })

  it('drops a wink still pending after the pose settled when the page hides', async () => {
    const { api, props, player } = mountPeek({ bundle: shades })

    api.onReady()
    vi.advanceTimersByTime(3000)
    expect(api.phase.value).toBe('settled')
    props.active = false
    await nextTick()
    expect(player.stop).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(40)
    expect(player.wink).not.toHaveBeenCalled()
  })

  it('stops the running greeting when the page hides mid-entrance', async () => {
    const { api, props, player } = mountPeek()

    api.onReady()
    vi.advanceTimersByTime(2500)
    expect(player.wave).toHaveBeenCalledOnce()
    props.active = false
    await nextTick()
    expect(api.phase.value).toBe('settled')
    expect(api.handArcs.value).toBe('')
    expect(player.stop).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1000)
    expect(player.wink).not.toHaveBeenCalled()
  })

  it('hides the buddy for an invalid bundle or failed art', () => {
    const invalid = parseBuddyManifest({ ...structuredClone(FIXTURE_BUDDY_MANIFEST), rigVersion: 1 }, resolve)
    expect(invalid).toBeNull()
    expect(mountPeek({ bundle: invalid }).api.visible.value).toBe(false)

    const { api, emit } = mountPeek()
    api.onFailed()
    expect(api.visible.value).toBe(false)
    expect(emit).toHaveBeenCalledWith('failed')
    expect(peekSource).toContain('v-if="visible && bundle && layout"')
  })
})

describe('ctxaBuddyPeek structure', () => {
  const template = peekSource.slice(peekSource.indexOf('<template>'), peekSource.indexOf('<style scoped>'))
  const css = peekSource.slice(peekSource.indexOf('<style scoped>'))

  it('puts the pose outside CtxaBuddy and the grip paw and arcs beside it', () => {
    const pose = template.indexOf('class="ctxa-buddy-peek__pose"')
    const buddy = template.indexOf('<CtxaBuddy')
    const arcs = template.indexOf('class="ctxa-buddy-peek__arcs"')
    const grip = template.indexOf('class="ctxa-buddy-peek__grip"')

    expect(pose).toBeGreaterThan(-1)
    expect(buddy).toBeGreaterThan(pose)
    expect(arcs).toBeGreaterThan(buddy)
    expect(grip).toBeGreaterThan(arcs)
    expect(template).toContain('wall\n')
    expect(template).toContain(':silhouette="silhouette"')
  })

  it('animates only transform and opacity, with no filter, drop-shadow or script animation', () => {
    const animated = [...css.matchAll(/@keyframes[\s\S]*?\n\}/g)].map(block => block[0]).join('\n')
    const properties = new Set([...animated.matchAll(/([a-z-]+):/g)].map(match => match[1]))

    expect([...properties].filter(name => !['transform', 'opacity', 'animation-timing-function'].includes(name))).toEqual([])
    for (const source of [peekSource, buddySource]) {
      expect(source).not.toMatch(/\bfilter\s*:/)
      expect(source).not.toContain('drop-shadow')
      expect(source).not.toContain('.animate(')
      expect(source).not.toContain('<animate')
    }
  })

  it('keeps the overlay out of the layout and out of the way of taps', () => {
    expect(template).toContain(`overlay ? 'fixed left-0 right-0`)
    expect(template).toContain(`tappable ? 'pointer-events-auto' : 'pointer-events-none'`)
    expect(template).toContain(':interactive="tappable"')
  })

  it('hides the retreat and the waiting buddy under reduced motion', () => {
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'), css.indexOf('@keyframes'))

    expect(reduced).toMatch(/\.ctxa-buddy-peek__pose--exit \{\s*visibility: hidden/)
    expect(reduced).toContain('animation: none;')
  })
})

describe('ctxaBuddy in wall mode', () => {
  it('stacks the figure silhouette first and hand silhouettes below every art layer', () => {
    const api = mountBuddy(timi)
    const roles = api.shownLayers.value.map((layer: BuddyLayer) => layer.role === 'silhouette' ? `${layer.variant}-${layer.part}` : layer.role)

    expect(roles.slice(0, 3)).toEqual(['rim-figure', 'rim-hand', 'rim-hand'])
    expect(roles).not.toContain('shadow-figure')
  })

  it('tucks the outer hand away and moves the inner hand and its silhouette together', () => {
    const api = mountBuddy(timi)
    const outer = findLayer(timi, layer => layer.role === 'hand' && layer.side === 'right')
    const inner = findLayer(timi, layer => layer.role === 'hand' && layer.side === 'left')
    const innerOutline = findLayer(timi, layer => layer.role === 'silhouette' && layer.part === 'hand' && layer.side === 'left' && layer.variant === 'rim')
    const outerOutline = findLayer(timi, layer => layer.role === 'silhouette' && layer.part === 'hand' && layer.side === 'right' && layer.variant === 'rim')

    expect(api.layerClass(outer)).toContain('ctxa-buddy__layer--tucked')
    expect(api.layerClass(outerOutline)).toContain('ctxa-buddy__layer--tucked')
    expect(api.layerClass(inner)).not.toContain('ctxa-buddy__layer--tucked')

    expect(api.wave()).toBe(true)
    vi.advanceTimersByTime(20)
    expect(api.layerClass(inner)).toContain('ctxa-buddy__hands--wave')
    expect(api.layerClass(innerOutline)).toContain('ctxa-buddy__hands--wave')
    expect(api.layerClass(outer)).not.toContain('ctxa-buddy__hands--wave')
    const { transformOrigin: _innerOrigin, ...innerVars } = api.layerStyle(inner)
    const { transformOrigin: _outlineOrigin, ...outlineVars } = api.layerStyle(innerOutline)
    expect(innerVars).toEqual(outlineVars)
    expect(innerVars).toMatchObject({ '--ctxa-wave-r': String(timi.entrance.wave.r) })
  })

  it('ends a running wave when it becomes inactive but lets the greeting finish when it becomes active', async () => {
    const hidden = mountBuddy(timi, true)
    const inner = findLayer(timi, layer => layer.role === 'hand' && layer.side === 'left')

    hidden.wave()
    vi.advanceTimersByTime(20)
    expect(hidden.layerClass(inner)).toContain('ctxa-buddy__hands--wave')
    hidden.props.active = false
    await nextTick()
    expect(hidden.gestures.value.wave).toBe('')
    vi.advanceTimersByTime(600)
    expect(hidden.layerClass(inner)).not.toContain('ctxa-buddy__hands--wave')

    const settling = mountBuddy(timi, false)
    settling.wave()
    vi.advanceTimersByTime(20)
    settling.props.active = true
    await nextTick()
    vi.advanceTimersByTime(600)
    expect(settling.layerClass(inner)).toContain('ctxa-buddy__hands--wave')
  })

  it('winks only the wall-side eye and slides eyewear by the bundle offset', () => {
    const api = mountBuddy(shades)
    const wallEye = findLayer(shades, layer => layer.role === 'eye' && layer.side === shades.entrance.grip.side)
    const otherEye = findLayer(shades, layer => layer.role === 'eye' && layer.side !== shades.entrance.grip.side)
    const eyewear = findLayer(shades, layer => layer.role === 'eyewear')

    api.wink()
    vi.advanceTimersByTime(20)
    expect(api.layerClass(wallEye)).toContain('ctxa-buddy__eyes--wink')
    expect(api.layerClass(otherEye)).not.toContain('ctxa-buddy__eyes--wink')
    expect(api.pushEyewear(true)).toBe(true)
    expect(api.layerStyle(eyewear)).toMatchObject({ '--ctxa-slide-x': '0%' })
  })

  it('waves the inner hand, winks the wall-side eye and asks for the hand arcs on a body tap', () => {
    const api = mountBuddy(timi, true)
    const inner = findLayer(timi, layer => layer.role === 'hand' && layer.side === timi.entrance.wave.side)
    const wallEye = findLayer(timi, layer => layer.role === 'eye' && layer.side === timi.entrance.grip.side)

    api.onTap('body')
    expect(api.emit).toHaveBeenCalledWith('waved')
    expect(api.emit).toHaveBeenCalledWith('react', 'body')
    vi.advanceTimersByTime(20)
    expect(api.layerClass(inner)).toContain('ctxa-buddy__hands--wave')
    expect(api.layerClass(wallEye)).not.toContain('ctxa-buddy__eyes--wink')
    vi.advanceTimersByTime(300)
    expect(api.layerClass(wallEye)).toContain('ctxa-buddy__eyes--wink')
  })

  it('twitches the ears on a head tap, or pushes the eyewear on forms that wear it', () => {
    const plain = mountBuddy(timi, true)
    plain.onTap('head')
    vi.advanceTimersByTime(20)
    expect(plain.gestures.value.ears).toBe('twitch')
    expect(plain.gestures.value.eyewear).toBe('')
    expect(plain.emit).not.toHaveBeenCalledWith('waved')

    const shaded = mountBuddy(shades, true)
    shaded.onTap('head')
    vi.advanceTimersByTime(20)
    expect(shaded.gestures.value.eyewear).toBe('push')
    expect(shaded.gestures.value.ears).toBe('')
  })

  it('keeps the triple-tap reaction and plays no wave for it', () => {
    const api = mountBuddy(timi, true)

    api.onTap('head')
    api.onTap('head')
    vi.advanceTimersByTime(1000)
    api.emit.mockClear()
    api.onTap('head')
    expect(api.emit).toHaveBeenCalledWith('react', 'combo')
    expect(api.emit).not.toHaveBeenCalledWith('waved')
    vi.advanceTimersByTime(20)
    expect(api.gestures.value.rig).toBe('combo-lean-left')
    expect(api.gestures.value.eyes).toBe('squint-long')
  })

  it('keeps the combo squint when fast head taps on an eyewear form leave blinks pending', () => {
    const api = mountBuddy(shades, true)

    api.onTap('head')
    vi.advanceTimersByTime(150)
    api.onTap('head')
    vi.advanceTimersByTime(150)
    api.onTap('head')
    expect(api.emit).toHaveBeenLastCalledWith('react', 'combo')
    // The earlier pushes had blinks due at 560 / 860 ms after taps 1 and 2 (260 to 710 ms from here).
    let elapsed = 0
    for (const at of [20, 280, 430, 580, 730, 880, 960]) {
      vi.advanceTimersByTime(at - elapsed)
      elapsed = at
      expect(api.gestures.value.eyes).toBe('squint-long')
    }
  })

  it('keeps the combo squint over a pending idle eyewear blink and a pending body-tap wink', () => {
    const random = vi.spyOn(Math, 'random')
    try {
      // Delay roll 0 (2600 ms), then an action roll that lands on the eyewear push for Shades.
      random.mockReturnValueOnce(0).mockReturnValueOnce(0.8).mockReturnValue(0)
      const api = mountBuddy(shades, true)
      vi.advanceTimersByTime(2600 + 20)
      expect(api.gestures.value.eyewear).toBe('push')

      const wallEye = findLayer(shades, layer => layer.role === 'eye' && layer.side === shades.entrance.grip.side)
      api.onTap('body')
      api.onTap('body')
      api.onTap('body')
      expect(api.emit).toHaveBeenLastCalledWith('react', 'combo')
      vi.advanceTimersByTime(20)
      expect(api.gestures.value.eyes).toBe('squint-long')
      // The idle blinks were due at 560 and 860 ms after the push, the wink 300 ms after the taps.
      vi.advanceTimersByTime(900)
      expect(api.gestures.value.eyes).toBe('squint-long')
      expect(api.layerClass(wallEye)).not.toContain('ctxa-buddy__eyes--wink')
    }
    finally {
      random.mockRestore()
    }
  })

  it('drops a wink still queued inside play() when the combo takes the eyes', () => {
    const api = mountBuddy(shades, true)
    const wallEye = findLayer(shades, layer => layer.role === 'eye' && layer.side === shades.entrance.grip.side)

    api.onTap('body')
    vi.advanceTimersByTime(150)
    api.onTap('body')
    // Tap 2 calls wink() at 450 ms; its class would be written at 470 ms.
    vi.advanceTimersByTime(310)
    api.onTap('body')
    expect(api.emit).toHaveBeenLastCalledWith('react', 'combo')
    vi.advanceTimersByTime(40)
    const classes = api.layerClass(wallEye)
    expect(classes).toContain('ctxa-buddy__eyes--squint-long')
    expect(classes).not.toContain('ctxa-buddy__eyes--wink')
    vi.advanceTimersByTime(900)
    expect(api.layerClass(wallEye)).not.toContain('ctxa-buddy__eyes--wink')
  })

  it('ends a wink already playing when the third tap lands', () => {
    const api = mountBuddy(shades, true)
    const wallEye = findLayer(shades, layer => layer.role === 'eye' && layer.side === shades.entrance.grip.side)

    api.onTap('body')
    vi.advanceTimersByTime(150)
    api.onTap('body')
    // Tap 2 owns the eyes, so its wink is the one playing (written at 470 ms).
    vi.advanceTimersByTime(340)
    expect(api.layerClass(wallEye)).toContain('ctxa-buddy__eyes--wink')
    api.onTap('body')
    expect(api.emit).toHaveBeenLastCalledWith('react', 'combo')
    expect(api.layerClass(wallEye)).not.toContain('ctxa-buddy__eyes--wink')
    for (const step of [20, 30, 100, 400, 300]) {
      vi.advanceTimersByTime(step)
      const classes = api.layerClass(wallEye)
      expect(classes).toContain('ctxa-buddy__eyes--squint-long')
      expect(classes).not.toContain('ctxa-buddy__eyes--wink')
    }
  })

  describe('hands every channel to the triple-tap combo', () => {
    type Api = ReturnType<typeof mountBuddy>
    interface Earlier {
      name: string
      /** Stands in for the earlier tap or idle action that left this gesture behind. */
      start: (api: Api) => void
      /** A layer and the class the gesture puts on it once written. */
      shows: (bundle: BuddyBundle) => [BuddyLayer, string]
      forms?: BuddyBundle[]
    }
    const eye = (bundle: BuddyBundle) => findLayer(bundle, layer => layer.role === 'eye' && layer.side === bundle.entrance.grip.side)
    const innerHand = (bundle: BuddyBundle) => findLayer(bundle, layer => layer.role === 'hand' && layer.side === bundle.entrance.wave.side)
    const ear = (bundle: BuddyBundle) => findLayer(bundle, layer => layer.role === 'ear')
    const earlier: Earlier[] = [
      { name: 'eyes blink', start: api => api.blink(), shows: bundle => [eye(bundle), 'ctxa-buddy__eyes--blink'] },
      { name: 'wall-side wink', start: api => api.wink(), shows: bundle => [eye(bundle), 'ctxa-buddy__eyes--wink'] },
      { name: 'inner-hand wave', start: api => api.wave(), shows: bundle => [innerHand(bundle), 'ctxa-buddy__hands--wave'] },
      { name: 'ear twitch', start: api => api.twitchEars(), shows: bundle => [ear(bundle), 'ctxa-buddy__ears--twitch'] },
      { name: 'ear settle', start: api => api.settleEars(), shows: bundle => [ear(bundle), 'ctxa-buddy__ears--settle'] },
      { name: 'glance with its mid blink', start: api => api.glance(1, -0.4), shows: bundle => [eye(bundle), 'look'] },
      {
        name: 'eyewear push with its staged blinks',
        start: api => api.pushEyewear(),
        shows: bundle => [findLayer(bundle, layer => layer.role === 'eyewear'), 'ctxa-buddy__eyewear--push'],
        forms: [shades],
      },
    ]
    const GESTURE_CLASS = /^ctxa-buddy__(?:eyes|hands|ears|eyewear)--/

    function hasClass(api: Api, layer: BuddyLayer, name: string) {
      return name === 'look' ? Object.keys(api.lookStyle(layer)).length > 0 : api.layerClass(layer).includes(name)
    }

    /** Only the combo shows: squint-long on the eyes, the flip on every hand and hand silhouette, the combo rig. */
    function expectComboOnly(api: Api) {
      expect(api.gestures.value.rig).toMatch(/^combo-/)
      for (const layer of api.shownLayers.value as BuddyLayer[]) {
        const gestures = api.layerClass(layer).filter((name: string) => GESTURE_CLASS.test(name))
        if (layer.role === 'eye')
          expect(gestures).toEqual(['ctxa-buddy__eyes--squint-long'])
        else if (layer.role === 'hand' || (layer.role === 'silhouette' && layer.part === 'hand'))
          expect(gestures).toEqual(['ctxa-buddy__hands--flip'])
        else
          expect(gestures).toEqual([])
        expect(api.lookStyle(layer)).toEqual({})
      }
    }

    const cases = [timi, shades].flatMap(form => earlier
      .filter(item => !item.forms || item.forms.includes(form))
      .flatMap(item => (['queued', 'active'] as const).map(mode => ({ form, formName: form === timi ? 'Timi' : 'Shades', item, mode }))))

    it.each(cases)('$formName: $item.name ($mode) gives way to the combo', ({ form, item, mode }) => {
      const api = mountBuddy(form, true)
      // Two body taps leave their own wave playing and wink pending; the third tap starts the combo.
      api.onTap('body')
      api.onTap('body')
      vi.advanceTimersByTime(200)
      item.start(api)
      const [layer, shown] = item.shows(form)
      if (mode === 'queued') {
        vi.advanceTimersByTime(10)
        if (shown !== 'look')
          expect(hasClass(api, layer, shown)).toBe(false)
      }
      else {
        vi.advanceTimersByTime(20)
        expect(hasClass(api, layer, shown)).toBe(true)
      }
      api.onTap('body')
      expect(api.emit).toHaveBeenLastCalledWith('react', 'combo')
      let elapsed = 0
      for (const at of [0, 20, 300, 600, 900]) {
        vi.advanceTimersByTime(at - elapsed)
        elapsed = at
        expect(hasClass(api, layer, shown)).toBe(false)
        if (at)
          expectComboOnly(api)
      }
      // Once the combo ends, nothing an earlier action had scheduled comes back.
      vi.advanceTimersByTime(1200)
      for (const each of api.shownLayers.value as BuddyLayer[])
        expect(api.layerClass(each).filter((name: string) => GESTURE_CLASS.test(name))).toEqual([])
    })
  })

  it('plays one sparse idle action at a time from what the bundle can draw', () => {
    const random = vi.spyOn(Math, 'random')
    try {
      // Delay roll 0 (2600 ms), then the action roll near 1: the wave, timi's rarest action.
      random.mockReturnValueOnce(0).mockReturnValueOnce(0.999).mockReturnValue(0)
      const api = mountBuddy(timi, true)
      vi.advanceTimersByTime(2600 + 20)
      expect(api.gestures.value.wave).toBe('wave')

      // A tick that lands while a gesture is still playing lets it finish instead of adding a blink.
      vi.advanceTimersByTime(2600 - 20 - 100)
      api.wink()
      vi.advanceTimersByTime(100)
      expect(api.gestures.value.wink).toBe('wink')
      expect(api.gestures.value.eyes).toBe('')
      vi.advanceTimersByTime(2600 + 20)
      expect(api.gestures.value.eyes).toBe('blink')
    }
    finally {
      random.mockRestore()
    }
  })

  it('has no looping breath', () => {
    expect(buddySource).not.toMatch(/--breathing|ctxa-buddy-breathe|infinite/)
  })

  it('plays no idle actions in the answer page overlay or the completion dialog', () => {
    const session = readFileSync('src/pages/session/index.vue', 'utf8')
    const overlay = session.slice(session.indexOf('<CtxaBuddyPeek'), session.indexOf('/>', session.indexOf('<CtxaBuddyPeek')))
    expect(overlay).toContain('overlay')
    expect(overlay).toContain(':idle="false"')
    const dialog = readFileSync('src/components/ctxa/SessionCompletionDialog.vue', 'utf8')
    expect(dialog).toMatch(/<CtxaBuddyPeek[^>]*:idle="false"/)
  })

  it('uses the paper shadow in light theme and the sticker rim in dark theme', () => {
    expect(buddySource).toMatch(/\.ctxa-buddy__silhouette--shadow \{\s*opacity: 0\.12;\s*transform: translate\(1\.2%, 1\.8%\);/)
    expect(buddySource).toMatch(/\.ctxa-buddy__silhouette--rim \{\s*opacity: 0\.94;\s*\}/)
  })
})
