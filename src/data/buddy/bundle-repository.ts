import type { BuddyBundle } from '@/domain/buddy/manifest'
import { accountRuntimeConfig } from '@/config/account-runtime'
import { parseBuddyManifest, resolveBuddyAssetUrl } from '@/domain/buddy/manifest'
import { APP_CACHE_KEY_PREFIX } from '@/services/app-cache'
import { FIXTURE_BUDDY_MANIFESTS } from './fixture'

// Loads Server-delivered bundles using the catalog version as part of the cache identity.
// Any failure resolves to null: callers hide the buddy and learning continues.

export interface BuddyBundleRepository {
  loadBundle: (manifestUrl: string, expectedVersion?: string) => Promise<BuddyBundle | null>
}

export interface BuddyManifestStorage {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
}

export type BuddyManifestTransport = (options: UniNamespace.RequestOptions) => unknown

/** Regenerable data under the clearable app cache prefix, so “clear cache” may remove it. */
export const BUDDY_MANIFEST_CACHE_PREFIX = `${APP_CACHE_KEY_PREFIX}buddy-manifest.`

const defaultStorage: BuddyManifestStorage = {
  getStorageSync: key => uni.getStorageSync(key),
  setStorageSync: (key, value) => uni.setStorageSync(key, value),
}

function defaultTransport(options: UniNamespace.RequestOptions) {
  return uni.request(options)
}

function cacheKey(manifestUrl: string, expectedVersion?: string): string {
  const identity = `${manifestUrl}#${expectedVersion ?? ''}`
  let hash = 5381
  for (let index = 0; index < identity.length; index++)
    hash = ((hash << 5) + hash + identity.charCodeAt(index)) >>> 0
  return `${BUDDY_MANIFEST_CACHE_PREFIX}${hash.toString(16)}`
}

function parse(manifestUrl: string, source: unknown): BuddyBundle | null {
  if (Object.hasOwn(FIXTURE_BUDDY_MANIFESTS, manifestUrl))
    return parseBuddyManifest(source, file => resolveBuddyAssetUrl(manifestUrl, file))
  if (typeof source !== 'object' || source === null || !('bundle' in source))
    return null
  const manifest = source.bundle
  if (typeof manifest !== 'object' || manifest === null || !('layers' in manifest) || !Array.isArray(manifest.layers))
    return null
  if (manifest.layers.some(layer => typeof layer !== 'object' || layer === null || typeof layer.url !== 'string' || !layer.url.startsWith('https://') || layer.format !== 'image/svg+xml'))
    return null
  return parseBuddyManifest(manifest, () => '')
}

export function createRemoteBuddyBundleRepository({
  transport = defaultTransport,
  storage = defaultStorage,
  timeoutMs = 10_000,
}: {
  transport?: BuddyManifestTransport
  storage?: BuddyManifestStorage
  timeoutMs?: number
} = {}): BuddyBundleRepository {
  const loaded = new Map<string, Promise<BuddyBundle | null>>()

  function readCache(manifestUrl: string, expectedVersion?: string): BuddyBundle | null {
    try {
      const cached = storage.getStorageSync(cacheKey(manifestUrl, expectedVersion))
      if (typeof cached === 'object' && cached !== null && (cached as { url?: unknown }).url === manifestUrl) {
        const bundle = parse(manifestUrl, (cached as { manifest?: unknown }).manifest)
        return !expectedVersion || bundle?.version === expectedVersion ? bundle : null
      }
    }
    catch {
      // Unreadable cache entries behave like a cache miss.
    }
    return null
  }

  function download(manifestUrl: string): Promise<unknown> {
    return new Promise((resolve) => {
      transport({
        url: manifestUrl,
        method: 'GET',
        header: { Accept: 'application/json' },
        dataType: 'json',
        timeout: timeoutMs,
        success: response => resolve(response.statusCode >= 200 && response.statusCode < 300 ? response.data : null),
        fail: () => resolve(null),
      })
    })
  }

  async function load(manifestUrl: string, expectedVersion?: string): Promise<BuddyBundle | null> {
    const cached = readCache(manifestUrl, expectedVersion)
    if (cached)
      return cached
    const source = await download(manifestUrl)
    const parsed = parse(manifestUrl, source)
    const bundle = !expectedVersion || parsed?.version === expectedVersion ? parsed : null
    if (bundle) {
      try {
        storage.setStorageSync(cacheKey(manifestUrl, expectedVersion), { url: manifestUrl, manifest: source })
      }
      catch {
        // A full storage quota only costs a later re-download.
      }
    }
    return bundle
  }

  return {
    loadBundle(manifestUrl, expectedVersion) {
      if (!manifestUrl.startsWith('https://'))
        return Promise.resolve(null)
      const identity = `${manifestUrl}#${expectedVersion ?? ''}`
      const existing = loaded.get(identity)
      if (existing)
        return existing
      const pending = load(manifestUrl, expectedVersion).then((bundle) => {
        if (!bundle)
          loaded.delete(identity) // failures are not remembered, so the next load retries
        return bundle
      })
      loaded.set(identity, pending)
      return pending
    },
  }
}

/** Packaged mock buddy for tests and explicit mock-provider mode; never a production fallback. */
export function createFixtureBuddyBundleRepository(): BuddyBundleRepository {
  const bundles = new Map(Object.entries(FIXTURE_BUDDY_MANIFESTS).map(([url, manifest]) => [url, parse(url, manifest)]))
  return {
    loadBundle: manifestUrl => Promise.resolve(bundles.get(manifestUrl) ?? null),
  }
}

let repository: BuddyBundleRepository | null = null

export function useBuddyBundleRepository(): BuddyBundleRepository {
  repository ??= accountRuntimeConfig.backendMode === 'fixture'
    ? createFixtureBuddyBundleRepository()
    : createRemoteBuddyBundleRepository()
  return repository
}
