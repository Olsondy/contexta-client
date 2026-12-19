export const APP_CACHE_KEY_PREFIX = 'ctxa.cache.'

export interface CacheStorageAdapter {
  getStorageInfoSync: () => { keys?: string[] }
  getStorageSync: (key: string) => unknown
  removeStorageSync: (key: string) => void
}

export interface CacheSummary {
  bytes: number
  entryCount: number
}

export interface CacheClearResult extends CacheSummary {
  failedEntryCount: number
  remainingBytes: number
  remainingEntryCount: number
}

function utf8ByteLength(value: string): number {
  let bytes = 0
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0
    if (codePoint <= 0x7F)
      bytes += 1
    else if (codePoint <= 0x7FF)
      bytes += 2
    else if (codePoint <= 0xFFFF)
      bytes += 3
    else
      bytes += 4
  }
  return bytes
}

function serializedSize(value: unknown): number {
  try {
    const serialized = JSON.stringify(value)
    return utf8ByteLength(serialized ?? '')
  }
  catch {
    return utf8ByteLength(String(value ?? ''))
  }
}

export function formatCacheSize(bytes: number): string {
  const safeBytes = Math.max(0, Math.round(bytes))
  if (safeBytes < 1024)
    return `${safeBytes} B`
  if (safeBytes < 1024 * 1024)
    return `${(safeBytes / 1024).toFixed(safeBytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(safeBytes / (1024 * 1024)).toFixed(1)} MB`
}

export function createAppCacheService(storage: CacheStorageAdapter) {
  function cacheKeys() {
    const keys = storage.getStorageInfoSync().keys ?? []
    return keys.filter(key => key.startsWith(APP_CACHE_KEY_PREFIX))
  }

  function getSummary(): CacheSummary {
    const keys = cacheKeys()
    return {
      entryCount: keys.length,
      bytes: keys.reduce((total, key) => total + serializedSize(storage.getStorageSync(key)), 0),
    }
  }

  function clear(): CacheClearResult {
    const summary = getSummary()
    let failedEntryCount = 0
    cacheKeys().forEach((key) => {
      try {
        storage.removeStorageSync(key)
      }
      catch {
        failedEntryCount += 1
      }
    })
    const remaining = getSummary()
    return {
      ...summary,
      failedEntryCount,
      remainingBytes: remaining.bytes,
      remainingEntryCount: remaining.entryCount,
    }
  }

  return { getSummary, clear }
}

let appCacheServiceSingleton: ReturnType<typeof createAppCacheService> | undefined

export function useAppCacheService() {
  appCacheServiceSingleton ??= createAppCacheService({
    getStorageInfoSync: () => uni.getStorageInfoSync(),
    getStorageSync: key => uni.getStorageSync(key),
    removeStorageSync: key => uni.removeStorageSync(key),
  })
  return appCacheServiceSingleton
}
