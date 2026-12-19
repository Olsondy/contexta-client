const QQ_PKCE_STORAGE_KEY = 'ctxa.account.qq-pkce.v1'

export interface QqPkceTransaction {
  codeVerifier: string
  codeChallenge: string
}

export interface QqOAuthAdapter {
  createPkceTransaction: () => Promise<QqPkceTransaction>
  rememberVerifier: (verifier: string) => void
  takeVerifier: () => string | null
  redirectToAuthorization: (url: string) => void
  readHandoffCode: () => string | null
  clearCallbackUrl: () => void
}

function toBase64Url(bytes: Uint8Array): string {
  // #ifdef H5
  let binary = ''
  bytes.forEach(value => binary += String.fromCharCode(value))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  // #endif
  // #ifndef H5
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
  // #endif
}

async function createPkceTransaction(): Promise<QqPkceTransaction> {
  // #ifdef H5
  const random = new Uint8Array(32)
  window.crypto.getRandomValues(random)
  const codeVerifier = toBase64Url(random)
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier))
  return { codeVerifier, codeChallenge: toBase64Url(new Uint8Array(digest)) }
  // #endif
  // #ifndef H5
  throw new Error('QQ OAuth 仅支持 H5。')
  // #endif
}

export function createQqOAuthAdapter(): QqOAuthAdapter {
  return {
    createPkceTransaction,
    rememberVerifier(verifier) {
      // #ifdef H5
      window.sessionStorage.setItem(QQ_PKCE_STORAGE_KEY, verifier)
      // #endif
    },
    takeVerifier() {
      let verifier: string | null = null
      // #ifdef H5
      verifier = window.sessionStorage.getItem(QQ_PKCE_STORAGE_KEY)
      window.sessionStorage.removeItem(QQ_PKCE_STORAGE_KEY)
      // #endif
      return verifier
    },
    redirectToAuthorization(url) {
      // #ifdef H5
      window.location.assign(url)
      // #endif
    },
    readHandoffCode() {
      let code: string | null = null
      // #ifdef H5
      code = new URL(window.location.href).searchParams.get('handoffCode')
      // #endif
      return code
    },
    clearCallbackUrl() {
      // #ifdef H5
      window.history.replaceState({}, '', window.location.pathname)
      // #endif
    },
  }
}
