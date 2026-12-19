import type { AcquisitionSource } from '@/types/account'
import { SHARE_TOKEN_QUERY_KEY } from '@/domain/share-challenge'

/** Channel QR codes open the mini program with `?ch=<channel>` on their path. */
export const ACQUISITION_CHANNEL_QUERY_KEY = 'ch'

const CHANNEL_PATTERN = /^[a-z0-9-]{1,32}$/
const SHARE_TOKEN_PATTERN = /^[\w-]{1,256}$/

export interface LaunchOptions {
  scene?: unknown
  query?: Record<string, unknown> | null
}

export interface AcquisitionSourceProvider {
  get: () => AcquisitionSource | undefined
}

function normalizeScene(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 99_999 ? value : undefined
}

function normalizeChannel(value: unknown): string | undefined {
  if (typeof value !== 'string')
    return undefined
  const channel = value.trim().toLowerCase()
  return CHANNEL_PATTERN.test(channel) ? channel : undefined
}

/** Share tokens are opaque URL-safe strings; anything else is not one of ours. */
export function normalizeShareToken(value: unknown): string | undefined {
  if (typeof value !== 'string')
    return undefined
  const token = value.trim()
  return SHARE_TOKEN_PATTERN.test(token) ? token : undefined
}

/** Drops anything the server would reject, so a bad launch link never blocks sign-in. */
export function readAcquisitionSource(launch: LaunchOptions | null | undefined): AcquisitionSource | undefined {
  const scene = normalizeScene(launch?.scene)
  const channel = normalizeChannel(launch?.query?.[ACQUISITION_CHANNEL_QUERY_KEY])
  const shareToken = normalizeShareToken(launch?.query?.[SHARE_TOKEN_QUERY_KEY])
  if (scene === undefined && channel === undefined && shareToken === undefined)
    return undefined
  return {
    ...(scene !== undefined ? { scene } : {}),
    ...(channel !== undefined ? { channel } : {}),
    ...(shareToken !== undefined ? { shareToken } : {}),
  }
}

function defaultLaunchOptions(): LaunchOptions {
  return uni.getLaunchOptionsSync() as LaunchOptions
}

export function createAcquisitionSourceProvider(
  getLaunchOptions: () => LaunchOptions | undefined = defaultLaunchOptions,
): AcquisitionSourceProvider {
  return {
    get() {
      try {
        return readAcquisitionSource(getLaunchOptions())
      }
      catch {
        return undefined
      }
    },
  }
}
