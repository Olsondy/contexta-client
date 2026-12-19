import type { RawBuddyManifest } from '@/domain/buddy/manifest'
import { describe, expect, it } from 'vitest'
import { FIXTURE_BUDDY_MANIFEST, FIXTURE_EYEWEAR_BUDDY_MANIFEST } from '@/data/buddy/fixture'
import { buddyArtLayers, parseBuddyManifest, resolveBuddyAssetUrl } from '@/domain/buddy/manifest'

const MANIFEST_URL = 'https://assets.example.test/buddies/timi/131f7e7dbfd6/manifest.json'
const resolve = (file: string) => resolveBuddyAssetUrl(MANIFEST_URL, file)

function manifest(overrides: Record<string, unknown> = {}, source: RawBuddyManifest = FIXTURE_BUDDY_MANIFEST) {
  return { ...structuredClone(source), ...overrides }
}

function withEntrance(change: (entrance: Record<string, any>) => void) {
  const source = manifest()
  change(source.entrance as Record<string, any>)
  return source
}

function withLayer(role: string, change: (layer: Record<string, any>) => void, source: RawBuddyManifest = FIXTURE_BUDDY_MANIFEST) {
  const copy = manifest({}, source)
  change(copy.layers.find(layer => layer.role === role) as Record<string, any>)
  return copy
}

describe('buddy manifest', () => {
  it('maps the Timi rigVersion 2 manifest into a stacked bundle with resolved layer urls', () => {
    const bundle = parseBuddyManifest(manifest(), resolve)

    expect(bundle).toMatchObject({
      buddyId: 'timi',
      form: 'base',
      version: '131f7e7dbfd6',
      canvas: 1254,
      background: '#ece4d7',
      naturalCorner: 'bottom-right',
    })
    expect(bundle?.layers.map(layer => [layer.role, 'side' in layer ? layer.side : '-', 'variant' in layer ? layer.variant : '-'].join(':'))).toEqual([
      'silhouette:-:shadow',
      'silhouette:left:shadow',
      'silhouette:right:shadow',
      'silhouette:-:rim',
      'silhouette:left:rim',
      'silhouette:right:rim',
      'ear:left:-',
      'ear:right:-',
      'body:-:-',
      'eye:left:-',
      'eye:right:-',
      'hand:left:-',
      'hand:right:-',
    ])
    expect(bundle?.layers.find(layer => layer.role === 'body')?.url).toBe('https://assets.example.test/buddies/timi/131f7e7dbfd6/body.svg')
  })

  it('exposes ear hinges and ranges, hand ranges and eye look offsets', () => {
    const layers = parseBuddyManifest(manifest(), resolve)?.layers ?? []

    expect(layers.find(layer => layer.role === 'ear')).toMatchObject({
      side: 'left',
      pivot: { x: 385, y: 385 },
      range: [-6, 6],
      hinge: { from: [322, 448], to: [448, 322], normal: [-0.7071067811865476, -0.7071067811865476] },
    })
    expect(layers.find(layer => layer.role === 'hand')).toMatchObject({ side: 'left', range: [-16, 16] })
    expect(layers.find(layer => layer.role === 'eye')).toHaveProperty('look')
  })

  it('exposes silhouettes with variant, part and side, and eyewear with its slide', () => {
    const layers = parseBuddyManifest(manifest({}, FIXTURE_EYEWEAR_BUDDY_MANIFEST), resolve)?.layers ?? []

    expect(layers.filter(layer => layer.role === 'silhouette')).toEqual(expect.arrayContaining([
      expect.objectContaining({ variant: 'shadow', part: 'figure' }),
      expect.objectContaining({ variant: 'rim', part: 'hand', side: 'right', pivot: { x: 949.5, y: 968 } }),
    ]))
    expect(layers.find(layer => layer.role === 'eyewear')).toMatchObject({ slide: { x: 0, y: -140 }, z: 11 })
    expect(layers.find(layer => layer.role === 'eye')).toMatchObject({ look: { x: 14, y: 10 } })
  })

  it('exposes the wall-peek entrance poses, grip, wave and arcs', () => {
    const entrance = parseBuddyManifest(manifest({}, FIXTURE_EYEWEAR_BUDDY_MANIFEST), resolve)?.entrance

    expect(entrance).toMatchObject({
      type: 'wall-peek',
      tilt: 1.25,
      cut: 340,
      grip: { side: 'left', x: -258.5, outX: -558.5, y2: 256, y3: 86, r: 72 },
      wave: { side: 'right', x: 27, r: 16 },
      arcs: { head: { x: 907, r: -60, radii: [100, 160] }, hand: { x: 976.5, r: -15, radii: [150, 220] } },
    })
    expect(Object.keys(entrance?.poses ?? {})).toEqual(['hidden', 'crown', 'bob', 'split', 'overshoot', 'settle', 'rest', 'out'])
    expect(entrance?.poses.rest).toEqual({ x: -604.4023750521592, y: 192.84608048896655, r: 23.75 })
  })

  it('leaves the theme silhouettes out of the artwork layers', () => {
    const bundle = parseBuddyManifest(manifest(), resolve)!

    expect(buddyArtLayers(bundle).map(layer => layer.role)).toEqual(['ear', 'ear', 'body', 'eye', 'eye', 'hand', 'hand'])
  })

  it('orders layers by z rather than by file order', () => {
    const source = manifest()
    source.layers = [...source.layers].reverse()

    expect(parseBuddyManifest(source, resolve)?.layers.map(layer => layer.z)).toEqual([...Array.from({ length: 13 }).keys()])
  })

  it.each([1, 3])('rejects rigVersion %s', (rigVersion) => {
    expect(parseBuddyManifest(manifest({ rigVersion }), resolve)).toBeNull()
  })

  it.each([
    ['a non-object', null],
    ['a missing body layer', manifest({ layers: FIXTURE_BUDDY_MANIFEST.layers.filter(layer => layer.role !== 'body') })],
    ['an invalid background color', manifest({ background: 'red' })],
    ['an unknown natural corner', manifest({ naturalCorner: 'top-left' })],
    ['a non-positive canvas', manifest({ canvas: 0 })],
  ])('rejects %s', (_, source) => {
    expect(parseBuddyManifest(source, resolve)).toBeNull()
  })

  it.each([
    ['an old corner-peek entrance', withEntrance((entrance) => { entrance.type = 'corner-peek' })],
    ['a missing pose', withEntrance((entrance) => { delete entrance.poses.settle })],
    ['a pose without rotation', withEntrance((entrance) => { delete entrance.poses.rest.r })],
    ['a non-numeric cut', withEntrance((entrance) => { entrance.cut = '340' })],
    ['a grip without a side', withEntrance((entrance) => { entrance.grip.side = 'up' })],
    ['a grip without its second height', withEntrance((entrance) => { delete entrance.grip.y3 })],
    ['a wave without a swing', withEntrance((entrance) => { delete entrance.wave.r })],
    ['a missing hand arc', withEntrance((entrance) => { delete entrance.arcs.hand })],
    ['arcs without radii', withEntrance((entrance) => { entrance.arcs.head.radii = [] })],
  ])('rejects a malformed wall-peek entrance: %s', (_, source) => {
    expect(parseBuddyManifest(source, resolve)).toBeNull()
  })

  it.each([
    ['an eye without a side', withLayer('eye', (layer) => { delete layer.side })],
    ['a malformed eye look', withLayer('eye', (layer) => { layer.look = { x: 1 } })],
    ['an ear without a hinge', withLayer('ear', (layer) => { delete layer.hinge })],
    ['an ear hinge with a short point', withLayer('ear', (layer) => { layer.hinge.to = [1] })],
    ['an inverted ear range', withLayer('ear', (layer) => { layer.range = [6, -6] })],
    ['a hand without a range', withLayer('hand', (layer) => { delete layer.range })],
    ['eyewear without a slide', withLayer('eyewear', (layer) => { delete layer.slide }, FIXTURE_EYEWEAR_BUDDY_MANIFEST)],
    ['a silhouette with an unknown variant', withLayer('silhouette', (layer) => { layer.variant = 'glow' })],
    ['a hand silhouette without a side', withLayer('silhouette', (layer) => { layer.part = 'hand' })],
  ])('rejects %s', (_, source) => {
    expect(parseBuddyManifest(source, resolve)).toBeNull()
  })

  it.each(['../body.svg', 'nested/body.svg', 'https://evil.test/body.svg', '//evil.test/body.svg', 'body.png'])(
    'rejects layer files that are not plain svg names in the bundle: %s',
    (file) => {
      const source = withLayer('body', (layer) => {
        layer.file = file
      })
      expect(parseBuddyManifest(source, resolve)).toBeNull()
    },
  )

  it('ignores unknown roles and unknown optional fields', () => {
    const source = manifest({ mood: 'sunny' })
    source.layers = [...source.layers, { role: 'tail', file: 'tail.svg', z: 99, pivot: { x: 1, y: 1 }, bytes: 1 }]
    Object.assign(source.entrance, { sparkle: true })
    Object.assign(source.entrance.poses, { dance: { x: 0, y: 0, r: 0 } })
    Object.assign(source.layers.find(layer => layer.role === 'body')!, { blend: 'multiply' })

    const bundle = parseBuddyManifest(source, resolve)

    expect(bundle?.layers.map(layer => layer.role)).not.toContain('tail')
    expect(bundle?.layers.find(layer => layer.role === 'body')).not.toHaveProperty('blend')
    expect(bundle?.entrance).not.toHaveProperty('sparkle')
    expect(bundle?.entrance.poses).not.toHaveProperty('dance')
  })

  it('resolves asset urls next to the manifest for absolute and root-relative manifests', () => {
    expect(resolveBuddyAssetUrl('https://a.test/x/manifest.json', 'eye-left.svg')).toBe('https://a.test/x/eye-left.svg')
    expect(resolveBuddyAssetUrl('/static/fixtures/buddies/timi/base/manifest.json', 'body.svg'))
      .toBe('/static/fixtures/buddies/timi/base/body.svg')
  })
})
