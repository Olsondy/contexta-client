import { describe, expect, it } from 'vitest'
import { FIXTURE_BUDDY_MANIFEST, FIXTURE_EYEWEAR_BUDDY_MANIFEST } from '@/data/buddy/fixture'
import { parseBuddyManifest } from '@/domain/buddy/manifest'
import {
  BUDDY_COMBO_TAPS,
  BUDDY_COMBO_WINDOW_MS,
  BUDDY_PEEK_EXIT_MS,
  BUDDY_WALL_PEEK_MS,
  buddyIdleActions,
  buddyWallPeekCues,
  createBuddyTapTracker,
  nextBuddyIdleDelay,
  pickBuddyIdleAction,
  resolveBuddyMotionCapabilities,
  resolveBuddyPeekCorner,
  resolveBuddyPeekExit,
  resolveBuddyTapActions,
  resolveBuddyTilt,
  resolveBuddyWallPeekLayout,
} from '@/domain/buddy/motion'

const timi = parseBuddyManifest(FIXTURE_BUDDY_MANIFEST, file => `https://assets.example.test/${file}`)!
const shades = parseBuddyManifest(FIXTURE_EYEWEAR_BUDDY_MANIFEST, file => `https://assets.example.test/${file}`)!

describe('buddy motion', () => {
  it('spends the last part of a timed stay retreating and is gone when the stay ends', () => {
    expect(BUDDY_PEEK_EXIT_MS).toBe(700)
    expect(resolveBuddyPeekExit(6400)).toEqual({ exitAt: 5700, goneAt: 6400 })
  })

  it('retreats at once when the stay is shorter than the retreat', () => {
    expect(resolveBuddyPeekExit(300)).toEqual({ exitAt: 0, goneAt: 700 })
    expect(resolveBuddyPeekExit(0)).toEqual({ exitAt: 0, goneAt: 700 })
  })

  it('leans toward the screen centre from the natural corner', () => {
    expect(resolveBuddyTilt('bottom-left')).toBe('lean-right')
    expect(resolveBuddyTilt('bottom-right')).toBe('lean-left')
  })

  it('turns three taps inside the window into one combo and starts counting again', () => {
    const tracker = createBuddyTapTracker()

    expect(tracker.tap('head', 0)).toBe('head')
    expect(tracker.tap('body', 400)).toBe('body')
    expect(tracker.tap('body', 900)).toBe('combo')
    expect(tracker.tap('head', 1000)).toBe('head')
    expect(BUDDY_COMBO_TAPS).toBe(3)
  })

  it('forgets taps older than the combo window', () => {
    const tracker = createBuddyTapTracker()

    tracker.tap('head', 0)
    tracker.tap('head', 300)
    expect(tracker.tap('head', 300 + BUDDY_COMBO_WINDOW_MS + 1)).toBe('head')
  })

  it('reads which optional layers the bundle draws', () => {
    expect(resolveBuddyMotionCapabilities(timi)).toEqual({ look: true, ears: true, eyewear: false, hands: true })
    expect(resolveBuddyMotionCapabilities(shades)).toEqual({ look: true, ears: true, eyewear: true, hands: true })

    const bare = { ...timi, layers: timi.layers.filter(layer => layer.role === 'body' || layer.role === 'eye').map(layer => layer.role === 'eye' ? { ...layer, look: undefined } : layer) }
    expect(resolveBuddyMotionCapabilities(bare)).toEqual({ look: false, ears: false, eyewear: false, hands: false })
    // Only the hand on the wave side can wave.
    const outerOnly = { ...timi, layers: timi.layers.filter(layer => !(layer.role === 'hand' && layer.side === timi.entrance.wave.side)) }
    expect(resolveBuddyMotionCapabilities(outerOnly).hands).toBe(false)
  })

  it('offers each idle action only when its layers exist, never a breath', () => {
    const none = { look: false, ears: false, eyewear: false, hands: false }

    expect(buddyIdleActions(none)).toEqual(['blink'])
    expect(buddyIdleActions({ ...none, look: true })).toEqual(['blink', 'glance'])
    expect(buddyIdleActions({ ...none, ears: true })).toEqual(['blink', 'ear-twitch'])
    expect(buddyIdleActions({ ...none, eyewear: true })).toEqual(['blink', 'eyewear-push'])
    expect(buddyIdleActions({ ...none, hands: true })).toEqual(['blink', 'wave'])
    expect(buddyIdleActions(resolveBuddyMotionCapabilities(timi))).toEqual(['blink', 'glance', 'ear-twitch', 'wave'])
    expect(buddyIdleActions(resolveBuddyMotionCapabilities(shades))).toEqual(['blink', 'glance', 'ear-twitch', 'eyewear-push', 'wave'])
  })

  it('picks blinks most often and never an action the bundle cannot draw', () => {
    const all = { look: true, ears: true, eyewear: true, hands: true }
    const rolls = Array.from({ length: 900 }, (_, index) => index / 900)
    const count = (can: typeof all, action: string) => rolls.filter(roll => pickBuddyIdleAction(roll, can) === action).length

    expect(pickBuddyIdleAction(0, all)).toBe('blink')
    expect(pickBuddyIdleAction(0.999, all)).toBe('wave')
    expect(pickBuddyIdleAction(1, all)).toBe('wave')
    expect(count(all, 'blink')).toBeGreaterThan(count(all, 'glance'))
    expect(count(all, 'glance')).toBeGreaterThan(count(all, 'wave'))

    const none = { look: false, ears: false, eyewear: false, hands: false }
    expect(new Set(rolls.map(roll => pickBuddyIdleAction(roll, none)))).toEqual(new Set(['blink']))
    const timiPool = new Set(rolls.map(roll => pickBuddyIdleAction(roll, resolveBuddyMotionCapabilities(timi))))
    expect(timiPool).toEqual(new Set(['blink', 'glance', 'ear-twitch', 'wave']))
  })

  it('maps a head tap to the ears, or to the eyewear on forms that wear it', () => {
    const timiCan = resolveBuddyMotionCapabilities(timi)
    const shadesCan = resolveBuddyMotionCapabilities(shades)

    expect(resolveBuddyTapActions('head', timiCan)).toEqual(['ear-twitch'])
    expect(resolveBuddyTapActions('head', shadesCan)).toEqual(['eyewear-push'])
    expect(resolveBuddyTapActions('head', { ...timiCan, ears: false })).toEqual([])
  })

  it('maps a body tap to a wave, a wink and the hand arcs, and keeps the combo as it was', () => {
    const timiCan = resolveBuddyMotionCapabilities(timi)

    expect(resolveBuddyTapActions('body', timiCan)).toEqual(['wave', 'wink', 'hand-arcs'])
    expect(resolveBuddyTapActions('body', resolveBuddyMotionCapabilities(shades))).toEqual(['wave', 'wink', 'hand-arcs'])
    expect(resolveBuddyTapActions('body', { ...timiCan, hands: false })).toEqual(['blink'])
    expect(resolveBuddyTapActions('combo', timiCan)).toEqual([])
  })

  it('spaces idle gestures out between 2.6 and 5.2 seconds', () => {
    expect(nextBuddyIdleDelay(0)).toBe(2600)
    expect(nextBuddyIdleDelay(0.999)).toBeLessThan(5200)
  })
})

describe('buddy wall peek layout', () => {
  it('turns every bundle pose into canvas-relative CSS variables without recomputing it', () => {
    const { style } = resolveBuddyWallPeekLayout(timi, 136)

    expect(style).toMatchObject({
      '--ctxa-peek-hidden-x': '75.882%',
      '--ctxa-peek-hidden-r': '-43.75deg',
      '--ctxa-peek-crown-y': '53.85%',
      '--ctxa-peek-bob-r': '-39.375deg',
      '--ctxa-peek-split-r': '-30deg',
      '--ctxa-peek-overshoot-r': '-21.25deg',
      '--ctxa-peek-settle-r': '-24.5deg',
      '--ctxa-peek-rest-x': '46.759%',
      '--ctxa-peek-rest-r': '-23.75deg',
      '--ctxa-peek-out-y': '98.508%',
      '--ctxa-grip-x': '19.187%',
      '--ctxa-grip-out-x': '43.11%',
      '--ctxa-grip-y2': '20.415%',
      '--ctxa-grip-y3': '6.858%',
      '--ctxa-grip-r': '-72deg',
    })
    for (const name of ['hidden', 'crown', 'bob', 'split', 'overshoot', 'settle', 'rest', 'out'])
      expect(Object.keys(style)).toEqual(expect.arrayContaining([`--ctxa-peek-${name}-x`, `--ctxa-peek-${name}-y`, `--ctxa-peek-${name}-r`]))
  })

  it('pivots the grip on the outer hand and sizes the arcs for the display size', () => {
    const layout = resolveBuddyWallPeekLayout(timi, 125.4)

    expect(layout.grip).toEqual({ side: 'right', origin: '77.145% 77.193%' })
    expect(layout.arcs.head.style).toEqual({ left: '27.671%', top: '20.112%', transform: 'rotate(60deg)' })
    expect(layout.arcs.head.rings).toEqual([
      { left: '-10px', top: '-10px', width: '20px', height: '20px' },
      { left: '-16px', top: '-16px', width: '32px', height: '32px' },
    ])
    expect(layout.arcs.hand.rings).toHaveLength(2)
    expect(layout.arcWidth).toBe('1.5px')
    expect(resolveBuddyWallPeekLayout(timi, 240).arcWidth).toBe('2.68px')
  })

  it('takes the corner only from the natural corner, so both corners lean toward the screen centre', () => {
    expect(resolveBuddyPeekCorner(timi)).toBe('right')
    expect(resolveBuddyPeekCorner(shades)).toBe('left')
    expect(resolveBuddyWallPeekLayout(shades, 136).corner).toBe('left')
    // Bottom-right leans counter-clockwise (toward the left), bottom-left clockwise.
    expect(timi.entrance.poses.rest.r).toBeLessThan(0)
    expect(shades.entrance.poses.rest.r).toBeGreaterThan(0)
    expect(resolveBuddyWallPeekLayout(shades, 136).style['--ctxa-peek-rest-r']).toBe(`${shades.entrance.poses.rest.r}deg`)
  })
})

describe('buddy wall peek timeline', () => {
  it('plays the four frames inside 3000 ms and ends settled', () => {
    const cues = buddyWallPeekCues({ eyewear: false })
    const frames = cues.flatMap(cue => cue.kind === 'frame' ? [[cue.at, cue.frame]] : [])

    expect(BUDDY_WALL_PEEK_MS).toBe(3000)
    expect(frames).toEqual([[0, 1], [690, 2], [1080, 3], [2400, 4]])
    expect(cues.at(-1)).toEqual({ at: 3000, kind: 'settled' })
    expect(cues.map(cue => cue.at)).toEqual([...cues.map(cue => cue.at)].sort((a, b) => a - b))
  })

  it('times the ears, grip, glance, arcs, wave and wink to the parent spec', () => {
    const at = (kind: string) => buddyWallPeekCues({ eyewear: false }).filter(cue => cue.kind === kind).map(cue => cue.at)

    expect(at('ear-twitch')).toEqual([380])
    expect(at('grip-reach')).toEqual([880])
    expect(at('glance')).toEqual([1120])
    expect(at('grip-hold')).toEqual([1580])
    expect(at('ear-settle')).toEqual([1930])
    expect(at('head-arcs')).toEqual([1930])
    expect(at('wave')).toEqual([2400])
    expect(at('hand-arcs')).toEqual([2400])
    expect(at('wink')).toEqual([2700])
    expect(at('eyewear-push')).toEqual([])
  })

  it('pushes the eyewear quietly before a later wink', () => {
    const cues = buddyWallPeekCues({ eyewear: true })

    expect(cues.filter(cue => cue.kind === 'eyewear-push').map(cue => cue.at)).toEqual([2400])
    expect(cues.filter(cue => cue.kind === 'wink').map(cue => cue.at)).toEqual([3040])
  })
})
