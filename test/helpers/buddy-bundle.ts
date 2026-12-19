import type { BuddyWallPeekEntrance } from '@/domain/buddy/manifest'

/** A valid rigVersion 2 wall-peek entrance for hand-built test bundles. */
export function testWallPeekEntrance(): BuddyWallPeekEntrance {
  const hidden = { x: 0, y: 100, r: 0 }
  const rest = { x: 0, y: 0, r: 0 }
  return {
    type: 'wall-peek',
    tilt: 1.25,
    cut: 340,
    poses: { hidden, crown: rest, bob: rest, split: rest, overshoot: rest, settle: rest, rest, out: hidden },
    grip: { side: 'right', x: 0, outX: 0, y2: 0, y3: 0, r: 0 },
    wave: { side: 'left', x: 0, y: 0, r: 16 },
    arcs: { head: { x: 0, y: 0, r: 0, radii: [10, 16] }, hand: { x: 0, y: 0, r: 0, radii: [15, 22] } },
  }
}
