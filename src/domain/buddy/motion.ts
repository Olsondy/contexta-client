// Pure decisions behind the buddy player's motion. The keyframes themselves live in CtxaBuddy's
// and CtxaBuddyPeek scoped CSS; the wall-peek geometry comes from the bundle (ADR 0040 §2).
import type { BuddyArc, BuddyBundle, BuddyCorner, BuddySide } from './manifest'
import { BUDDY_WALL_PEEK_POSES } from './manifest'

export type BuddyTapZone = 'head' | 'body'
export type BuddyReaction = BuddyTapZone | 'combo'
export type BuddyLean = 'lean-left' | 'lean-right'

export const BUDDY_COMBO_TAPS = 3
export const BUDDY_COMBO_WINDOW_MS = 1200

/** Tilts pivot on the bottom edge and lean the top toward the screen centre (ADR 0040 §2). */
export function resolveBuddyTilt(naturalCorner: BuddyCorner): BuddyLean {
  return naturalCorner === 'bottom-left' ? 'lean-right' : 'lean-left'
}

export function createBuddyTapTracker(windowMs = BUDDY_COMBO_WINDOW_MS) {
  let taps: number[] = []
  return {
    /** Returns the reaction for this tap; the third tap inside the window becomes a combo. */
    tap(zone: BuddyTapZone, now: number): BuddyReaction {
      taps = taps.filter(at => now - at < windowMs).concat(now)
      if (taps.length >= BUDDY_COMBO_TAPS) {
        taps = []
        return 'combo'
      }
      return zone
    },
  }
}

/** The idle and tap actions of the settled buddy (ADR 0040 §4). One plays at a time. */
export type BuddyIdleAction = 'blink' | 'glance' | 'ear-twitch' | 'eyewear-push' | 'wave'
export type BuddyTapAction = BuddyIdleAction | 'wink' | 'hand-arcs'

/** Which optional layers the bundle draws; an action exists only when its layers do. */
export interface BuddyMotionCapabilities {
  /** An eye layer with a `look` offset. */
  look: boolean
  ears: boolean
  eyewear: boolean
  /** The hand that waves (the inner hand in wall mode). */
  hands: boolean
}

export function resolveBuddyMotionCapabilities(
  bundle: Pick<BuddyBundle, 'layers' | 'entrance'>,
): BuddyMotionCapabilities {
  const { layers } = bundle
  return {
    look: layers.some(layer => layer.role === 'eye' && Boolean(layer.look)),
    ears: layers.some(layer => layer.role === 'ear'),
    eyewear: layers.some(layer => layer.role === 'eyewear'),
    hands: layers.some(layer => layer.role === 'hand' && layer.side === bundle.entrance.wave.side),
  }
}

/** Relative weights: blinks stay the most common, the larger gestures the rarest. */
const IDLE_WEIGHTS: Array<[BuddyIdleAction, number]> = [
  ['blink', 3],
  ['glance', 2],
  ['ear-twitch', 2],
  ['eyewear-push', 1],
  ['wave', 1],
]

function hasLayersFor(action: BuddyIdleAction, can: BuddyMotionCapabilities): boolean {
  switch (action) {
    case 'blink':
      return true
    case 'glance':
      return can.look
    case 'ear-twitch':
      return can.ears
    case 'eyewear-push':
      return can.eyewear
    case 'wave':
      return can.hands
  }
}

/** The idle pool for a bundle; no looping breath, and nothing a missing layer would need. */
export function buddyIdleActions(can: BuddyMotionCapabilities): BuddyIdleAction[] {
  return IDLE_WEIGHTS.filter(([action]) => hasLayersFor(action, can)).map(([action]) => action)
}

/** Picks one idle action from the pool by weight; `roll` is in 0..1. */
export function pickBuddyIdleAction(roll: number, can: BuddyMotionCapabilities): BuddyIdleAction {
  const pool = IDLE_WEIGHTS.filter(([action]) => hasLayersFor(action, can))
  const total = pool.reduce((sum, [, weight]) => sum + weight, 0)
  let left = Math.min(Math.max(roll, 0), 0.999999) * total
  for (const [action, weight] of pool) {
    if (left < weight)
      return action
    left -= weight
  }
  return 'blink'
}

/**
 * The layer actions of a tap (the rig squash, squint and hearts are always played on top).
 * Head: the eyewear is pushed up when there is one, else the ears twitch. Body: the inner hand
 * waves, the wall-side eye winks and the hand arcs pop; without that hand the buddy blinks.
 * The triple-tap combo keeps its existing reaction and adds no layer action here.
 */
export function resolveBuddyTapActions(reaction: BuddyReaction, can: BuddyMotionCapabilities): BuddyTapAction[] {
  if (reaction === 'head') {
    if (can.eyewear)
      return ['eyewear-push']
    return can.ears ? ['ear-twitch'] : []
  }
  if (reaction === 'body')
    return can.hands ? ['wave', 'wink', 'hand-arcs'] : ['blink']
  return []
}

/** Idle gestures stay sparse; nothing renders between them. */
export function nextBuddyIdleDelay(roll: number): number {
  return Math.round(2600 + roll * 2600)
}

/** The wall-peek entrance and retreat lengths (ADR 0040 §2). */
export const BUDDY_WALL_PEEK_MS = 3000
export const BUDDY_PEEK_EXIT_MS = 700

export interface BuddyPeekExit {
  /** Ms after the entrance starts when the retreat begins. */
  exitAt: number
  /** Ms after the entrance starts when the buddy is gone. */
  goneAt: number
}

/**
 * A timed peek stays `leaveAfter` ms in total, counted from the entrance, and spends the last part
 * retreating. Stays shorter than the retreat start it at once.
 */
export function resolveBuddyPeekExit(leaveAfter: number): BuddyPeekExit {
  const exitAt = Math.max(0, leaveAfter - BUDDY_PEEK_EXIT_MS)
  return { exitAt, goneAt: exitAt + BUDDY_PEEK_EXIT_MS }
}

/** The four frames of the wall peek: 1 sneak, 2 grip, 3 lean out, 4 greet. 0 is before the entrance. */
export type BuddyWallPeekFrame = 0 | 1 | 2 | 3 | 4

export type BuddyWallPeekCue =
  | { at: number, kind: 'frame', frame: BuddyWallPeekFrame }
  | { at: number, kind: 'ear-twitch' | 'grip-reach' | 'glance' | 'grip-hold' | 'ear-settle' | 'head-arcs' }
  | { at: number, kind: 'eyewear-push' | 'wave' | 'hand-arcs' | 'wink' | 'settled' }

/**
 * The client-owned part of the wall peek: when each beat happens inside the 3000 ms entrance.
 * Pose geometry is not here; it comes from the bundle and is played by CSS keyframes whose stops
 * (12 / 17 / 23 / 36 / 52 / 64 / 72 / 80 %) match these frames. With eyewear the buddy quietly
 * pushes its glasses up while waving, so the wink waits until the glasses are clear.
 */
export function buddyWallPeekCues({ eyewear }: { eyewear: boolean }): BuddyWallPeekCue[] {
  const cues: BuddyWallPeekCue[] = [
    { at: 0, kind: 'frame', frame: 1 },
    { at: 380, kind: 'ear-twitch' },
    { at: 690, kind: 'frame', frame: 2 },
    { at: 880, kind: 'grip-reach' },
    { at: 1080, kind: 'frame', frame: 3 },
    { at: 1120, kind: 'glance' },
    { at: 1580, kind: 'grip-hold' },
    { at: 1930, kind: 'ear-settle' },
    { at: 1930, kind: 'head-arcs' },
    { at: 2400, kind: 'frame', frame: 4 },
    ...(eyewear ? [{ at: 2400, kind: 'eyewear-push' } as const] : []),
    { at: 2400, kind: 'wave' },
    { at: 2400, kind: 'hand-arcs' },
    { at: eyewear ? 3040 : 2700, kind: 'wink' },
    { at: BUDDY_WALL_PEEK_MS, kind: 'settled' },
  ]
  return cues.sort((a, b) => a.at - b.at)
}

export type BuddyPeekCorner = 'left' | 'right'

/** The corner (and with it the wall and the lean) comes only from the bundle's natural corner. */
export function resolveBuddyPeekCorner(bundle: Pick<BuddyBundle, 'naturalCorner'>): BuddyPeekCorner {
  return bundle.naturalCorner === 'bottom-left' ? 'left' : 'right'
}

export interface BuddyArcLayout {
  /** Group position (canvas %) and rotation. */
  style: Record<string, string>
  /** Concentric rings, innermost first, sized in px for the display size. */
  rings: Array<Record<string, string>>
}

export interface BuddyWallPeekLayout {
  corner: BuddyPeekCorner
  /** Pose and grip CSS variables for the wall-peek keyframes, as canvas % and degrees. */
  style: Record<string, string>
  /** The outer paw gripping the wall: which hand, and its pivot as the transform origin. */
  grip: { side: BuddySide, origin: string }
  arcs: { head: BuddyArcLayout, hand: BuddyArcLayout }
  /** Arc stroke width in px: 14 canvas units, never thinner than 1.5px. */
  arcWidth: string
}

/**
 * Wall-peek geometry, read straight from the bundle (ADR 0040 §2). Poses are signed for the natural
 * corner and pivot on the bottom centre of the canvas; the client only converts units.
 */
export function resolveBuddyWallPeekLayout(
  bundle: Pick<BuddyBundle, 'canvas' | 'naturalCorner' | 'entrance' | 'layers'>,
  size: number,
): BuddyWallPeekLayout {
  const percent = (value: number) => `${Number((value / bundle.canvas * 100).toFixed(3))}%`
  const px = (value: number) => `${Number((value * size / bundle.canvas).toFixed(2))}px`
  const { poses, grip, arcs } = bundle.entrance
  const style: Record<string, string> = {}
  for (const name of BUDDY_WALL_PEEK_POSES) {
    style[`--ctxa-peek-${name}-x`] = percent(poses[name].x)
    style[`--ctxa-peek-${name}-y`] = percent(poses[name].y)
    style[`--ctxa-peek-${name}-r`] = `${poses[name].r}deg`
  }
  style['--ctxa-grip-x'] = percent(grip.x)
  style['--ctxa-grip-out-x'] = percent(grip.outX)
  style['--ctxa-grip-y2'] = percent(grip.y2)
  style['--ctxa-grip-y3'] = percent(grip.y3)
  style['--ctxa-grip-r'] = `${grip.r}deg`

  const hand = bundle.layers.find(layer => layer.role === 'hand' && layer.side === grip.side)
  const pivot = hand?.pivot ?? { x: bundle.canvas / 2, y: bundle.canvas }
  const arcGroup = (arc: BuddyArc): BuddyArcLayout => ({
    style: { left: percent(arc.x), top: percent(arc.y), transform: `rotate(${arc.r}deg)` },
    rings: arc.radii.map(radius => ({ left: px(-radius), top: px(-radius), width: px(2 * radius), height: px(2 * radius) })),
  })
  return {
    corner: resolveBuddyPeekCorner(bundle),
    style,
    grip: { side: grip.side, origin: `${percent(pivot.x)} ${percent(pivot.y)}` },
    arcs: { head: arcGroup(arcs.head), hand: arcGroup(arcs.hand) },
    arcWidth: `${Math.max(1.5, Number((14 * size / bundle.canvas).toFixed(2)))}px`,
  }
}
