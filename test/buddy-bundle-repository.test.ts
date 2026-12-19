import type { BuddyManifestStorage } from '@/data/buddy/bundle-repository'
import { describe, expect, it } from 'vitest'
import {
  BUDDY_MANIFEST_CACHE_PREFIX,
  createFixtureBuddyBundleRepository,
  createRemoteBuddyBundleRepository,
} from '@/data/buddy/bundle-repository'
import { FIXTURE_BUDDY_MANIFEST, FIXTURE_BUDDY_MANIFEST_URL, FIXTURE_EYEWEAR_BUDDY_MANIFEST_URL } from '@/data/buddy/fixture'

const MANIFEST_URL = 'https://api.example.test/api/v1/buddies/timi/forms/base/asset-bundle'
const RESPONSE = {
  bundle: {
    ...FIXTURE_BUDDY_MANIFEST,
    layers: FIXTURE_BUDDY_MANIFEST.layers.map(({ file, ...layer }) => ({
      ...layer,
      format: 'image/svg+xml',
      url: `https://assets.example.test/buddies/timi/131f7e7dbfd6/${file}`,
    })),
  },
}

function memoryStorage(): BuddyManifestStorage & { entries: Map<string, unknown> } {
  const entries = new Map<string, unknown>()
  return {
    entries,
    getStorageSync: key => entries.get(key) ?? '',
    setStorageSync: (key, value) => { entries.set(key, value) },
  }
}

function transportReturning(statusCode: number, data: unknown) {
  const calls: string[] = []
  const transport = (options: UniNamespace.RequestOptions) => {
    calls.push(options.url)
    queueMicrotask(() => options.success?.({ statusCode, data } as UniNamespace.RequestSuccessCallbackResult))
  }
  return { calls, transport }
}

describe('buddy bundle repository', () => {
  it('downloads a manifest once and serves later loads from memory', async () => {
    const { calls, transport } = transportReturning(200, RESPONSE)
    const repository = createRemoteBuddyBundleRepository({ transport, storage: memoryStorage() })

    const [first, second] = await Promise.all([repository.loadBundle(MANIFEST_URL), repository.loadBundle(MANIFEST_URL)])
    const third = await repository.loadBundle(MANIFEST_URL)

    expect(first?.buddyId).toBe('timi')
    expect(second).toBe(first)
    expect(third).toBe(first)
    expect(calls).toEqual([MANIFEST_URL])
  })

  it('keeps manifests in the clearable app cache and reuses them without the network', async () => {
    const storage = memoryStorage()
    const online = transportReturning(200, RESPONSE)
    await createRemoteBuddyBundleRepository({ transport: online.transport, storage }).loadBundle(MANIFEST_URL)

    const offline = transportReturning(500, {})
    const bundle = await createRemoteBuddyBundleRepository({ transport: offline.transport, storage }).loadBundle(MANIFEST_URL)

    expect([...storage.entries.keys()].every(key => key.startsWith(BUDDY_MANIFEST_CACHE_PREFIX))).toBe(true)
    expect(BUDDY_MANIFEST_CACHE_PREFIX.startsWith('ctxa.cache.')).toBe(true)
    expect(bundle?.layers.find(layer => layer.role === 'body')?.url).toBe('https://assets.example.test/buddies/timi/131f7e7dbfd6/body.svg')
    expect(offline.calls).toEqual([])
  })

  it.each([
    ['a server error', 500, RESPONSE],
    ['an unsupported manifest', 200, { bundle: { ...RESPONSE.bundle, rigVersion: 99 } }],
    ['a rigVersion 1 manifest', 200, { bundle: { ...RESPONSE.bundle, rigVersion: 1 } }],
    ['a malformed wall-peek entrance', 200, { bundle: { ...RESPONSE.bundle, entrance: { ...RESPONSE.bundle.entrance, poses: {} } } }],
  ])('returns null for %s and retries on the next load', async (_, statusCode, data) => {
    const { calls, transport } = transportReturning(statusCode, data)
    const storage = memoryStorage()
    const repository = createRemoteBuddyBundleRepository({ transport, storage })

    expect(await repository.loadBundle(MANIFEST_URL)).toBeNull()
    expect(await repository.loadBundle(MANIFEST_URL)).toBeNull()
    expect(calls).toHaveLength(2)
    expect(storage.entries.size).toBe(0)
  })

  it('returns null when the network fails', async () => {
    const transport = (options: UniNamespace.RequestOptions) => {
      queueMicrotask(() => options.fail?.({ errMsg: 'request:fail' } as UniNamespace.GeneralCallbackResult))
    }
    const repository = createRemoteBuddyBundleRepository({ transport, storage: memoryStorage() })

    expect(await repository.loadBundle(MANIFEST_URL)).toBeNull()
  })

  it('keys cache entries by catalog version and rejects stale responses', async () => {
    const storage = memoryStorage()
    const { calls, transport } = transportReturning(200, RESPONSE)
    const repository = createRemoteBuddyBundleRepository({ transport, storage })
    expect(await repository.loadBundle(MANIFEST_URL, RESPONSE.bundle.version)).not.toBeNull()
    expect(await repository.loadBundle(MANIFEST_URL, 'new-version')).toBeNull()
    expect(calls).toHaveLength(2)
  })

  it('does not resolve relative filenames from a remote response', async () => {
    const { transport } = transportReturning(200, { bundle: FIXTURE_BUDDY_MANIFEST })
    const repository = createRemoteBuddyBundleRepository({ transport, storage: memoryStorage() })
    expect(await repository.loadBundle(MANIFEST_URL)).toBeNull()
  })

  it('refuses manifest urls that are not https', async () => {
    const { calls, transport } = transportReturning(200, RESPONSE)
    const repository = createRemoteBuddyBundleRepository({ transport, storage: memoryStorage() })

    expect(await repository.loadBundle('http://assets.example.test/manifest.json')).toBeNull()
    expect(calls).toEqual([])
  })

  it('serves the packaged fixture buddies offline and nothing else', async () => {
    const repository = createFixtureBuddyBundleRepository()

    const bundle = await repository.loadBundle(FIXTURE_BUDDY_MANIFEST_URL)
    const eyewear = await repository.loadBundle(FIXTURE_EYEWEAR_BUDDY_MANIFEST_URL)

    expect(bundle?.buddyId).toBe('timi')
    expect(bundle?.layers.map(layer => layer.url)).toContain('/static/fixtures/buddies/timi/base/hand-right.svg')
    expect(eyewear).toMatchObject({ buddyId: 'dalmatian', form: 'street-cool' })
    expect(eyewear?.layers.map(layer => layer.url)).toContain('/static/fixtures/buddies/dalmatian/street-cool/eyewear.svg')
    expect(await repository.loadBundle(MANIFEST_URL)).toBeNull()
    expect(await repository.loadBundle('/static/fixtures/buddies/timi/base/body.svg')).toBeNull()
  })
})
