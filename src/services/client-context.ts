import type { WechatClientContext } from '@/types/account'
import { PUBLIC_APP_VERSION } from '@/config/public-app-metadata'

export const CLIENT_INSTANCE_STORAGE_KEY = 'ctxa.installation.client-instance.v1'

interface ClientContextStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: string) => void
}

interface SystemInfo {
  platform?: string
  system?: string
}

export interface ClientContextProvider {
  get: () => WechatClientContext
}

function defaultStorageAdapter(): ClientContextStorageAdapter {
  return {
    getStorageSync: key => uni.getStorageSync(key),
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
  }
}

function defaultSystemInfo(): SystemInfo {
  return uni.getSystemInfoSync()
}

export function createClientInstanceId(random: () => number = Math.random): string {
  return Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join('')
}

function isClientInstanceId(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{16,128}$/.test(value)
}

export function resolveClientEnvironment(systemInfo: SystemInfo): Pick<WechatClientContext, 'runtime' | 'platform'> {
  const hostPlatform = systemInfo.platform?.trim().toLowerCase() ?? ''
  const system = systemInfo.system?.trim().toLowerCase() ?? ''
  const runtime = hostPlatform === 'devtools' ? 'devtools' : 'device'

  if (hostPlatform === 'ios' || system.includes('ios'))
    return { runtime, platform: 'ios' }
  if (hostPlatform === 'android' || system.includes('android'))
    return { runtime, platform: 'android' }
  if (hostPlatform === 'windows' || system.includes('windows'))
    return { runtime, platform: 'windows' }
  if (
    hostPlatform === 'mac'
    || hostPlatform === 'macos'
    || system.includes('mac os')
    || system.includes('macos')
  ) {
    return { runtime, platform: 'macos' }
  }
  if (hostPlatform === 'linux' || system.includes('linux'))
    return { runtime, platform: 'linux' }
  return { runtime, platform: 'unknown' }
}

export function createClientContextProvider(options: {
  storage?: ClientContextStorageAdapter
  getSystemInfo?: () => SystemInfo
  createInstanceId?: () => string
  appVersion?: string
} = {}): ClientContextProvider {
  const storage = options.storage ?? defaultStorageAdapter()
  const getSystemInfo = options.getSystemInfo ?? defaultSystemInfo
  const createInstanceId = options.createInstanceId ?? createClientInstanceId
  const appVersion = options.appVersion ?? PUBLIC_APP_VERSION
  let instanceId: string | null = null

  function resolveInstanceId(): string {
    if (instanceId)
      return instanceId
    try {
      const stored = storage.getStorageSync(CLIENT_INSTANCE_STORAGE_KEY)
      if (isClientInstanceId(stored)) {
        instanceId = stored
        return stored
      }
    }
    catch {
      // Keep an in-memory instance for this run when host storage is unavailable.
    }

    const created = createInstanceId()
    if (!isClientInstanceId(created))
      throw new Error('Client instance ID generator returned an invalid value')
    instanceId = created
    try {
      storage.setStorageSync(CLIENT_INSTANCE_STORAGE_KEY, created)
    }
    catch {
      // The login can proceed with the stable in-memory value for this run.
    }
    return created
  }

  return {
    get() {
      return {
        instanceId: resolveInstanceId(),
        ...resolveClientEnvironment(getSystemInfo()),
        appVersion,
      }
    },
  }
}
