import type { WechatEnvironmentVersion } from '@/adapters/wechat-environment'
import { readWechatEnvironmentVersion } from '@/adapters/wechat-environment'

export type AccountBackendMode = 'fixture' | 'remote'

export interface AccountRuntimeEnvironment {
  DEV?: boolean
  VITE_MOCK_PROVIDER_ENABLED?: string
  /** @deprecated Use VITE_MOCK_PROVIDER_ENABLED instead. */
  VITE_ACCOUNT_BACKEND_MODE?: string
  VITE_API_BASE_URL?: string
  VITE_API_BASE_URL_STAGING?: string
  VITE_API_BASE_URL_PRODUCTION?: string
  VITE_API_TIMEOUT_MS?: string
}

export interface AccountRuntimeConfig {
  mockProviderEnabled: boolean
  backendMode: AccountBackendMode
  apiBaseUrl: string
  apiTimeoutMs: number
  fixtureNotice: string | null
}

export const ACCOUNT_FIXTURE_NOTICE = 'LOCAL ACCOUNT FIXTURE — NOT A PRODUCTION BACKEND'
const DEFAULT_API_TIMEOUT_MS = 10_000

export class AccountRuntimeConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountRuntimeConfigError'
  }
}

function parseBackendMode(value: string | undefined): AccountBackendMode {
  const normalized = value?.trim().toLowerCase()

  if (!normalized || normalized === 'fixture')
    return 'fixture'
  if (normalized === 'remote')
    return 'remote'

  throw new AccountRuntimeConfigError(
    `Unsupported VITE_ACCOUNT_BACKEND_MODE: ${value}. Use "fixture" or "remote".`,
  )
}

function parseMockProviderEnabled(environment: AccountRuntimeEnvironment): boolean {
  const normalized = environment.VITE_MOCK_PROVIDER_ENABLED?.trim().toLowerCase()

  if (!normalized)
    return parseBackendMode(environment.VITE_ACCOUNT_BACKEND_MODE) === 'fixture'
  if (normalized === 'true')
    return true
  if (normalized === 'false')
    return false

  throw new AccountRuntimeConfigError(
    `Unsupported VITE_MOCK_PROVIDER_ENABLED: ${environment.VITE_MOCK_PROVIDER_ENABLED}. Use "true" or "false".`,
  )
}

function parseTimeout(value: string | undefined): number {
  if (!value)
    return DEFAULT_API_TIMEOUT_MS

  const timeout = Number(value)
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 60_000) {
    throw new AccountRuntimeConfigError(
      'VITE_API_TIMEOUT_MS must be an integer between 1000 and 60000.',
    )
  }

  return timeout
}

function normalizeApiBaseUrl(value: string | undefined, mode: AccountBackendMode, variable = 'VITE_API_BASE_URL'): string {
  const normalized = value?.trim().replace(/\/+$/, '') ?? ''

  if (mode === 'fixture')
    return normalized
  if (!normalized) {
    throw new AccountRuntimeConfigError(
      `${variable} is required when VITE_MOCK_PROVIDER_ENABLED=false.`,
    )
  }

  // Shared startup code cannot depend on the browser's global URL constructor.
  // Check the configured absolute address directly, including host and port.
  const url = /^([a-z][a-z\d+.-]*):\/\/(\[[a-f\d:.]+\]|[^\s:/?#\\[\]@%]+)(?::(\d+))?(?:[/?#][^\s\\]*)?$/i.exec(normalized)
  if (!url
    || (url[2].startsWith('[') && !url[2].includes(':'))
    || (url[3] !== undefined && Number(url[3]) > 65_535)) {
    throw new AccountRuntimeConfigError(`${variable} must be an absolute HTTP(S) URL.`)
  }

  const protocol = url[1].toLowerCase()
  if (protocol !== 'http' && protocol !== 'https')
    throw new AccountRuntimeConfigError(`${variable} must use HTTP or HTTPS.`)

  return normalized
}

export function resolveAccountRuntimeConfig(
  environment: AccountRuntimeEnvironment = import.meta.env,
  wechatEnvironmentVersion: WechatEnvironmentVersion | null = null,
): AccountRuntimeConfig {
  const mockProviderEnabled = parseMockProviderEnabled(environment)
  const backendMode: AccountBackendMode = mockProviderEnabled ? 'fixture' : 'remote'
  let apiBaseUrl = environment.VITE_API_BASE_URL
  if (!environment.DEV && !mockProviderEnabled && wechatEnvironmentVersion !== null) {
    // Validate both embedded origins before using either. A release never falls
    // back to staging, nor does an experience build borrow the production URL.
    const staging = normalizeApiBaseUrl(environment.VITE_API_BASE_URL_STAGING, backendMode, 'VITE_API_BASE_URL_STAGING')
    const production = normalizeApiBaseUrl(environment.VITE_API_BASE_URL_PRODUCTION, backendMode, 'VITE_API_BASE_URL_PRODUCTION')
    if (!staging.startsWith('https://') || !production.startsWith('https://'))
      throw new AccountRuntimeConfigError('WeChat staging and production API origins must use HTTPS.')
    apiBaseUrl = wechatEnvironmentVersion === 'release' ? production : staging
  }

  return Object.freeze({
    mockProviderEnabled,
    backendMode,
    apiBaseUrl: normalizeApiBaseUrl(apiBaseUrl, backendMode),
    apiTimeoutMs: parseTimeout(environment.VITE_API_TIMEOUT_MS),
    fixtureNotice: backendMode === 'fixture' ? ACCOUNT_FIXTURE_NOTICE : null,
  })
}

let wechatEnvironmentVersion: WechatEnvironmentVersion | null = null
// #ifdef MP-WEIXIN
if (!import.meta.env.DEV && import.meta.env.UNI_PLATFORM === 'mp-weixin' && !parseMockProviderEnabled(import.meta.env))
  wechatEnvironmentVersion = readWechatEnvironmentVersion()
// #endif

export const accountRuntimeConfig = resolveAccountRuntimeConfig(import.meta.env, wechatEnvironmentVersion)
