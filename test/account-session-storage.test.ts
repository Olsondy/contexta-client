import type { AccountStorageAdapter } from '../src/services/account-session-storage'
import type { AccountSession } from '../src/types/account'
import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_SESSION_STORAGE_KEY,
  AccountSessionStorageError,
  createAccountSessionStorage,
} from '../src/services/account-session-storage'

function validSession(): AccountSession {
  return {
    accessToken: 'fixture-token',
    expiresAt: Date.now() + 3_600_000,
    sessionId: 'session-1',
    provider: 'wechat',
    account: {
      id: 'account-1',
      displayName: '测试用户',
      avatarUrl: null,
      maskedPhone: null,
      provider: 'wechat',
      status: 'active',
    },
  }
}

function createMemoryAdapter(initialValue?: unknown) {
  let value = initialValue
  const removed: string[] = []
  const adapter: AccountStorageAdapter = {
    getStorageSync: () => value,
    setStorageSync: (_key, nextValue) => {
      value = nextValue
    },
    removeStorageSync: (key) => {
      removed.push(key)
      value = undefined
    },
  }

  return { adapter, removed, readRaw: () => value }
}

describe('account session storage', () => {
  it('writes and restores a versioned session', () => {
    const memory = createMemoryAdapter()
    const storage = createAccountSessionStorage(memory.adapter)
    const session = validSession()

    storage.write(session)

    expect(memory.readRaw()).toContain('"version":1')
    expect(storage.read()).toEqual(session)
  })

  it('restores a session cached before custom avatars, ignoring its preset ID', () => {
    const session = validSession()
    const legacy = {
      ...session,
      account: { ...session.account, avatarUrl: 'https://cdn.example/preset.webp', avatarPresetId: 'preset-1' },
    }
    const memory = createMemoryAdapter(JSON.stringify({ version: 1, session: legacy }))

    expect(createAccountSessionStorage(memory.adapter).read()?.account).toEqual({
      ...session.account,
      avatarUrl: 'https://cdn.example/preset.webp',
    })
  })

  it('fails closed and removes malformed or expired data', () => {
    const malformed = createMemoryAdapter('{not-json')
    expect(createAccountSessionStorage(malformed.adapter).read()).toBeNull()
    expect(malformed.removed).toContain(ACCOUNT_SESSION_STORAGE_KEY)

    const expired = createMemoryAdapter(JSON.stringify({
      version: 1,
      session: { ...validSession(), expiresAt: Date.now() - 1 },
    }))
    expect(createAccountSessionStorage(expired.adapter).read()).toBeNull()
    expect(expired.removed).toContain(ACCOUNT_SESSION_STORAGE_KEY)
  })

  it('isolates mock and remote sessions without deleting the remote session', () => {
    const values = new Map<string, string>()
    const adapter: AccountStorageAdapter = {
      getStorageSync: key => values.get(key),
      setStorageSync: (key, value) => { values.set(key, value) },
      removeStorageSync: (key) => { values.delete(key) },
    }
    const remote = createAccountSessionStorage(adapter)
    const fixture = createAccountSessionStorage(adapter, { backendMode: 'fixture' })
    const formalSession = validSession()
    remote.write(formalSession)
    expect(fixture.read()).toBeNull()
    const mockSession = { ...validSession(), sessionId: 'fixture-wechat-session' }
    fixture.write(mockSession)
    expect(remote.read()).toEqual(formalSession)
    expect(fixture.read()).toEqual(mockSession)
    fixture.clear()
    expect(remote.read()).toEqual(formalSession)
  })

  it('discards legacy mock sessions from the shared key before remote restoration', () => {
    const memory = createMemoryAdapter(JSON.stringify({
      version: 1,
      session: { ...validSession(), sessionId: 'fixture-wechat-session' },
    }))
    expect(createAccountSessionStorage(memory.adapter).read()).toBeNull()
    expect(memory.removed).toEqual([ACCOUNT_SESSION_STORAGE_KEY])
  })

  it('isolates API origins and never restores unscoped legacy credentials into either environment', () => {
    const values = new Map<string, string>()
    const adapter: AccountStorageAdapter = {
      getStorageSync: key => values.get(key),
      setStorageSync: (key, value) => { values.set(key, value) },
      removeStorageSync: (key) => { values.delete(key) },
    }
    const legacy = createAccountSessionStorage(adapter)
    const legacySession = validSession()
    legacy.write(legacySession)
    const staging = createAccountSessionStorage(adapter, {
      backendMode: 'remote',
      apiBaseUrl: 'https://api-staging.mycontexta.com',
    })
    const production = createAccountSessionStorage(adapter, {
      backendMode: 'remote',
      apiBaseUrl: 'https://api.mycontexta.com',
    })
    expect(staging.read()).toBeNull()
    expect(production.read()).toBeNull()
    staging.write({ ...validSession(), accessToken: 'staging-token' })
    expect(production.read()).toBeNull()
    production.write({ ...validSession(), accessToken: 'production-token' })
    expect(staging.read()?.accessToken).toBe('staging-token')
    expect(production.read()?.accessToken).toBe('production-token')
    staging.clear()
    expect(production.read()?.accessToken).toBe('production-token')
    expect(legacy.read()).toEqual(legacySession)
  })

  it('surfaces host storage failures without exposing session contents', () => {
    const storage = createAccountSessionStorage({
      getStorageSync: () => {
        throw new Error('host failure')
      },
      setStorageSync: () => {
        throw new Error('host failure')
      },
      removeStorageSync: () => {
        throw new Error('host failure')
      },
    })

    expect(() => storage.read()).toThrow(AccountSessionStorageError)
    expect(() => storage.write(validSession())).toThrow('无法保存账户会话。')
    expect(() => storage.clear()).toThrow('无法清除账户会话。')
  })
})
