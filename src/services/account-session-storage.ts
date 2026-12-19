import type { AccountSession } from '@/types/account'
import { parseAccountSession } from '@/domain/account'

export const ACCOUNT_SESSION_STORAGE_KEY = 'ctxa.account.session.v1'
const ACCOUNT_SESSION_STORAGE_VERSION = 1

export interface AccountStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: string) => void
  removeStorageSync: (key: string) => void
}

export interface AccountSessionStorage {
  read: () => AccountSession | null
  write: (session: AccountSession) => void
  clear: () => void
}

export class AccountSessionStorageError extends Error {
  readonly kind = 'storage' as const

  constructor(message: string) {
    super(message)
    this.name = 'AccountSessionStorageError'
  }
}

function defaultStorageAdapter(): AccountStorageAdapter {
  return {
    getStorageSync: key => uni.getStorageSync(key),
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
    removeStorageSync: key => uni.removeStorageSync(key),
  }
}

function clearCorruptedValue(adapter: AccountStorageAdapter, storageKey: string) {
  try {
    adapter.removeStorageSync(storageKey)
  }
  catch {
    // A corrupted session still fails closed even when the host storage cannot remove it.
  }
}

export function createAccountSessionStorage(
  adapter: AccountStorageAdapter = defaultStorageAdapter(),
  options: { backendMode: 'fixture' | 'remote', apiBaseUrl?: string } = { backendMode: 'remote' },
): AccountSessionStorage {
  const remoteKey = options.apiBaseUrl
    ? `${ACCOUNT_SESSION_STORAGE_KEY}.${encodeURIComponent(options.apiBaseUrl)}`
    : ACCOUNT_SESSION_STORAGE_KEY
  const storageKey = options.backendMode === 'fixture' ? 'ctxa.account.fixture-session.v1' : remoteKey
  return {
    read() {
      let raw: unknown
      try {
        raw = adapter.getStorageSync(storageKey)
      }
      catch {
        throw new AccountSessionStorageError('无法读取账户会话。')
      }

      if (raw === undefined || raw === null || raw === '')
        return null

      try {
        const payload = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (typeof payload !== 'object' || payload === null)
          throw new Error('Invalid stored session')

        const stored = payload as Record<string, unknown>
        if (stored.version !== ACCOUNT_SESSION_STORAGE_VERSION)
          throw new Error('Unsupported stored session version')

        const session = parseAccountSession(stored.session)
        // Legacy mock builds shared the remote key. Never send those credentials to the server.
        if (options.backendMode === 'remote' && (session.sessionId === 'fixture-wechat-session' || session.sessionId === 'fixture-qq-session'))
          throw new Error('Legacy fixture session')
        return session
      }
      catch {
        clearCorruptedValue(adapter, storageKey)
        return null
      }
    },

    write(session) {
      try {
        adapter.setStorageSync(storageKey, JSON.stringify({
          version: ACCOUNT_SESSION_STORAGE_VERSION,
          session,
        }))
      }
      catch {
        throw new AccountSessionStorageError('无法保存账户会话。')
      }
    },

    clear() {
      try {
        adapter.removeStorageSync(storageKey)
      }
      catch {
        throw new AccountSessionStorageError('无法清除账户会话。')
      }
    },
  }
}
