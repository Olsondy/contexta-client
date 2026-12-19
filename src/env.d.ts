/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Explicitly injected by Vite from the uni-app compiler platform. */
  readonly UNI_PLATFORM?: string
  /** Enables deterministic test fixtures for account, learning, and frozen content. */
  readonly VITE_MOCK_PROVIDER_ENABLED?: 'true' | 'false'
  /** @deprecated Use VITE_MOCK_PROVIDER_ENABLED instead. */
  /** Selects the explicit local fixture or the replaceable remote account contract. */
  readonly VITE_ACCOUNT_BACKEND_MODE?: 'fixture' | 'remote'
  /** Public API origin only. Never place a WeChat app secret in client environment files. */
  readonly VITE_API_BASE_URL?: string
  /** Embedded in the same WeChat package; selected by the host envVersion. */
  readonly VITE_API_BASE_URL_STAGING?: string
  readonly VITE_API_BASE_URL_PRODUCTION?: string
  readonly VITE_API_TIMEOUT_MS?: string
  /** JSON mapping of published color/gray medal artwork URLs; no assets are bundled. */
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
