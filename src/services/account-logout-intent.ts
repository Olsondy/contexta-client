export const WECHAT_EXPLICIT_LOGOUT_KEY = 'ctxa.account.wechat-explicit-logout.v1'

export interface AccountLogoutIntentStorage {
  hasWechatExplicitLogout: () => boolean
  markWechatExplicitLogout: () => void
  clearWechatExplicitLogout: () => void
}

export interface LogoutIntentStorageAdapter {
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: boolean) => void
  removeStorageSync: (key: string) => void
}

function defaultAdapter(): LogoutIntentStorageAdapter {
  return {
    getStorageSync: key => uni.getStorageSync(key),
    setStorageSync: (key, value) => uni.setStorageSync(key, value),
    removeStorageSync: key => uni.removeStorageSync(key),
  }
}

export function createAccountLogoutIntentStorage(
  adapter: LogoutIntentStorageAdapter = defaultAdapter(),
  apiBaseUrl?: string,
): AccountLogoutIntentStorage {
  const storageKey = apiBaseUrl
    ? `${WECHAT_EXPLICIT_LOGOUT_KEY}.${encodeURIComponent(apiBaseUrl)}`
    : WECHAT_EXPLICIT_LOGOUT_KEY
  return {
    hasWechatExplicitLogout: () => adapter.getStorageSync(storageKey) === true,
    markWechatExplicitLogout: () => adapter.setStorageSync(storageKey, true),
    clearWechatExplicitLogout: () => adapter.removeStorageSync(storageKey),
  }
}
