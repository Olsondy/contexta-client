// Buddy asset bundle manifest (Server ADR 0049 / 0100, rigVersion 2; Client ADR 0040 §1). Parsing is
// strict about what the player needs and tolerant of optional additions: unknown layer roles and
// fields are ignored, anything that would break stacking, motion or point outside the bundle rejects
// the whole manifest, and a rejected manifest hides the buddy.

export const SUPPORTED_BUDDY_RIG_VERSION = 2

export type BuddyLayerRole = 'body' | 'eye' | 'hand' | 'ear' | 'eyewear' | 'silhouette'
export type BuddySide = 'left' | 'right'
export type BuddyCorner = 'bottom-left' | 'bottom-right'
export type BuddySilhouetteVariant = 'shadow' | 'rim'
export type BuddySilhouettePart = 'figure' | 'hand'

export interface BuddyPoint {
  x: number
  y: number
}

/** A pose in canvas units and degrees, rotating about the bottom centre of the canvas. */
export interface BuddyPose extends BuddyPoint {
  r: number
}

/** Lower and upper bound in degrees. */
export type BuddyRange = readonly [number, number]

export interface BuddyEarHinge {
  from: readonly [number, number]
  to: readonly [number, number]
  normal: readonly [number, number]
}

interface BuddyLayerBase {
  url: string
  z: number
  pivot: BuddyPoint
}

/** Role-specific fields of a layer. */
export type BuddyLayerRoleFields =
  | { role: 'body' }
  | { role: 'eye', side: BuddySide, look?: BuddyPoint }
  | { role: 'ear', side: BuddySide, hinge: BuddyEarHinge, range: BuddyRange }
  | { role: 'hand', side: BuddySide, range: BuddyRange }
  | { role: 'eyewear', slide: BuddyPoint }
  | { role: 'silhouette', variant: BuddySilhouetteVariant, part: 'figure' }
  | { role: 'silhouette', variant: BuddySilhouetteVariant, part: 'hand', side: BuddySide }

export type BuddyLayer = BuddyLayerBase & BuddyLayerRoleFields

export const BUDDY_WALL_PEEK_POSES = ['hidden', 'crown', 'bob', 'split', 'overshoot', 'settle', 'rest', 'out'] as const
export type BuddyWallPeekPoseName = typeof BUDDY_WALL_PEEK_POSES[number]

export interface BuddyArc extends BuddyPose {
  radii: readonly number[]
}

export interface BuddyWallPeekEntrance {
  type: 'wall-peek'
  tilt: number
  cut: number
  poses: Record<BuddyWallPeekPoseName, BuddyPose>
  /** The outer hand gripping the wall, transformed independently of the body. */
  grip: { side: BuddySide, x: number, outX: number, y2: number, y3: number, r: number }
  /** The inner hand's offset and swing amplitude for the greeting wave. */
  wave: { side: BuddySide, x: number, y: number, r: number }
  arcs: { head: BuddyArc, hand: BuddyArc }
}

export interface BuddyBundle {
  buddyId: string
  form: string
  version: string
  canvas: number
  background: string
  naturalCorner: BuddyCorner
  entrance: BuddyWallPeekEntrance
  layers: BuddyLayer[]
}

type RawPoint = BuddyPoint
type RawPose = BuddyPose
type RawPair = number[]

/** Server-side manifest shape, as written by the asset pipeline (layers use `file` offline, `url` online). */
export interface RawBuddyManifest {
  rigVersion: number
  buddyId: string
  form: string
  version: string
  canvas: number
  background: string
  cropSide?: string
  naturalCorner: string
  entrance: {
    type: string
    tilt: number
    cut: number
    poses: Record<string, RawPose>
    grip: { side: string, x: number, outX: number, y2: number, y3: number, r: number }
    wave: { side: string, x: number, y: number, r: number }
    arcs: Record<string, RawPose & { radii: number[] }>
  }
  layers: Array<{
    role: string
    file?: string
    url?: string
    z: number
    pivot: RawPoint
    bytes?: number
    side?: string
    look?: RawPoint
    hinge?: { from: RawPair, to: RawPair, normal: RawPair }
    range?: RawPair
    slide?: RawPoint
    variant?: string
    part?: string
  }>
}

const LAYER_FILE = /^[\w-]+\.svg$/
const HEX_COLOR = /^#[0-9a-f]{6}$/i

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isSide = (value: unknown): value is BuddySide => value === 'left' || value === 'right'

function point(value: unknown): BuddyPoint | null {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y) ? { x: value.x, y: value.y } : null
}

function pose(value: unknown): BuddyPose | null {
  const at = point(value)
  return at && isRecord(value) && isFiniteNumber(value.r) ? { ...at, r: value.r } : null
}

function pair(value: unknown): [number, number] | null {
  return Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber) ? [value[0], value[1]] : null
}

function range(value: unknown): BuddyRange | null {
  const bounds = pair(value)
  return bounds && bounds[0] <= bounds[1] ? bounds : null
}

function hinge(value: unknown): BuddyEarHinge | null {
  if (!isRecord(value))
    return null
  const from = pair(value.from)
  const to = pair(value.to)
  const normal = pair(value.normal)
  return from && to && normal ? { from, to, normal } : null
}

function arc(value: unknown): BuddyArc | null {
  const at = pose(value)
  if (!at || !isRecord(value) || !Array.isArray(value.radii) || !value.radii.length)
    return null
  return value.radii.every(radius => isFiniteNumber(radius) && radius > 0) ? { ...at, radii: [...value.radii] } : null
}

function parseEntrance(value: unknown): BuddyWallPeekEntrance | null {
  if (!isRecord(value) || value.type !== 'wall-peek' || !isFiniteNumber(value.tilt) || !isFiniteNumber(value.cut))
    return null
  const { poses: rawPoses, grip, wave, arcs } = value
  if (!isRecord(rawPoses) || !isRecord(grip) || !isRecord(wave) || !isRecord(arcs))
    return null

  const poses = {} as Record<BuddyWallPeekPoseName, BuddyPose>
  for (const name of BUDDY_WALL_PEEK_POSES) {
    const parsed = pose(rawPoses[name])
    if (!parsed)
      return null
    poses[name] = parsed
  }
  if (!isSide(grip.side) || ![grip.x, grip.outX, grip.y2, grip.y3, grip.r].every(isFiniteNumber))
    return null
  const wavePose = pose(wave)
  if (!isSide(wave.side) || !wavePose)
    return null
  const head = arc(arcs.head)
  const hand = arc(arcs.hand)
  if (!head || !hand)
    return null

  return {
    type: 'wall-peek',
    tilt: value.tilt,
    cut: value.cut,
    poses,
    grip: { side: grip.side, x: grip.x as number, outX: grip.outX as number, y2: grip.y2 as number, y3: grip.y3 as number, r: grip.r as number },
    wave: { side: wave.side, ...wavePose },
    arcs: { head, hand },
  }
}

/** Role-specific fields; null means the layer is malformed and rejects the manifest. */
function parseLayerRole(layer: Record<string, unknown>): BuddyLayerRoleFields | null | undefined {
  const side = isSide(layer.side) ? layer.side : null
  switch (layer.role) {
    case 'body':
      return { role: 'body' }
    case 'eye': {
      if (!side)
        return null
      if (layer.look === undefined)
        return { role: 'eye', side }
      const look = point(layer.look)
      return look ? { role: 'eye', side, look } : null
    }
    case 'ear': {
      const earHinge = hinge(layer.hinge)
      const earRange = range(layer.range)
      return side && earHinge && earRange ? { role: 'ear', side, hinge: earHinge, range: earRange } : null
    }
    case 'hand': {
      const handRange = range(layer.range)
      return side && handRange ? { role: 'hand', side, range: handRange } : null
    }
    case 'eyewear': {
      const slide = point(layer.slide)
      return slide ? { role: 'eyewear', slide } : null
    }
    case 'silhouette': {
      if (layer.variant !== 'shadow' && layer.variant !== 'rim')
        return null
      if (layer.part === 'figure')
        return { role: 'silhouette', variant: layer.variant, part: 'figure' }
      return layer.part === 'hand' && side ? { role: 'silhouette', variant: layer.variant, part: 'hand', side } : null
    }
    default:
      return undefined // unknown roles are skipped
  }
}

/** Layer files live next to the manifest, so relative names resolve against its directory. */
/** The side of a layer that has one. */
export function buddyLayerSide(layer: BuddyLayer): BuddySide | undefined {
  return 'side' in layer ? layer.side : undefined
}

/**
 * The artwork layers, without the theme-dependent silhouettes, in stacking order. Renderers that do
 * not yet choose a silhouette variant by theme show only these (ADR 0040 §3).
 */
export function buddyArtLayers(bundle: Pick<BuddyBundle, 'layers'>): BuddyLayer[] {
  return bundle.layers.filter(layer => layer.role !== 'silhouette')
}

export function resolveBuddyAssetUrl(manifestUrl: string, file: string): string {
  return `${manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1)}${file}`
}

export function parseBuddyManifest(source: unknown, resolveLayerUrl: (file: string) => string): BuddyBundle | null {
  if (!isRecord(source) || source.rigVersion !== SUPPORTED_BUDDY_RIG_VERSION)
    return null
  const { buddyId, form, version, canvas, background, naturalCorner, layers } = source
  if (!isText(buddyId) || !isText(form) || !isText(version))
    return null
  if (!isFiniteNumber(canvas) || canvas <= 0 || !isText(background) || !HEX_COLOR.test(background))
    return null
  if (naturalCorner !== 'bottom-left' && naturalCorner !== 'bottom-right')
    return null
  const entrance = parseEntrance(source.entrance)
  if (!entrance || !Array.isArray(layers))
    return null

  const parsed: BuddyLayer[] = []
  for (const layer of layers) {
    if (!isRecord(layer))
      continue
    const role = parseLayerRole(layer)
    if (role === undefined)
      continue
    if (role === null || !isFiniteNumber(layer.z))
      return null
    const pivot = point(layer.pivot)
    const url = isText(layer.url) && /^https:\/\/\S+$/.test(layer.url)
      ? layer.url
      : isText(layer.file) && LAYER_FILE.test(layer.file)
        ? resolveLayerUrl(layer.file)
        : null
    if (!pivot || !url)
      return null
    parsed.push({ ...role, url, z: layer.z, pivot })
  }
  if (parsed.filter(layer => layer.role === 'body').length !== 1)
    return null

  return {
    buddyId,
    form,
    version,
    canvas,
    background,
    naturalCorner,
    entrance,
    layers: parsed.sort((a, b) => a.z - b.z),
  }
}
