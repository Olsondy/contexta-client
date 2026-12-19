export const ACCOUNT_NICKNAME_FALLBACK_STORAGE_KEY = 'ctxa.account.nickname-fallbacks.v1'
const ACCOUNT_NICKNAME_FALLBACK_STORAGE_VERSION = 1
const NICKNAME_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface AccountNicknameFallbackStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: string) => void
}

export interface AccountNicknameFallbackService {
  getOrCreate: (accountId: string) => string
}

function defaultStorageAdapter(): AccountNicknameFallbackStorageAdapter {
  return {
    getStorageSync: key => uni.getStorageSync(key),
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
  }
}

function readNames(adapter: AccountNicknameFallbackStorageAdapter): Record<string, string> {
  try {
    const raw = adapter.getStorageSync(ACCOUNT_NICKNAME_FALLBACK_STORAGE_KEY)
    if (raw === undefined || raw === null || raw === '')
      return {}

    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (typeof payload !== 'object' || payload === null)
      return {}

    const stored = payload as { version?: unknown, names?: unknown }
    if (stored.version !== ACCOUNT_NICKNAME_FALLBACK_STORAGE_VERSION)
      return {}
    if (typeof stored.names !== 'object' || stored.names === null || Array.isArray(stored.names))
      return {}

    const names: Record<string, string> = {}
    for (const [accountId, name] of Object.entries(stored.names)) {
      if (typeof name === 'string' && /^Contexta_[A-Z0-9]{4}$/.test(name))
        names[accountId] = name
    }
    return names
  }
  catch {
    return {}
  }
}

export function createAccountNicknameFallbackService(
  adapter: AccountNicknameFallbackStorageAdapter = defaultStorageAdapter(),
  random: () => number = Math.random,
): AccountNicknameFallbackService {
  return {
    getOrCreate(accountId) {
      const normalizedAccountId = accountId.trim()
      if (!normalizedAccountId)
        throw new Error('Cannot assign a nickname fallback without an account ID.')

      const names = readNames(adapter)
      const existing = names[normalizedAccountId]
      if (existing)
        return existing

      const characters = Array.from({ length: 4 }, () => {
        const value = random()
        const normalizedRandom = Number.isFinite(value)
          ? Math.min(Math.max(value, 0), 0.9999999999999999)
          : 0
        return NICKNAME_ALPHABET[Math.floor(normalizedRandom * NICKNAME_ALPHABET.length)]
      }).join('')
      const name = `Contexta_${characters}`

      adapter.setStorageSync(ACCOUNT_NICKNAME_FALLBACK_STORAGE_KEY, JSON.stringify({
        version: ACCOUNT_NICKNAME_FALLBACK_STORAGE_VERSION,
        names: { ...names, [normalizedAccountId]: name },
      }))

      return name
    },
  }
}
