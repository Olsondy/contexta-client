import { useAccountStore } from '@/stores/account'

const PROFILE_PATH = '/pages/profile/index'

/**
 * After an explicit logout the primary pages and the session shortcut send the learner to "我的",
 * which opens the existing login sheet once (the same path a 401 uses).
 */
export function useLoginEntry() {
  const account = useAccountStore()

  return function openLogin() {
    account.requestLoginPrompt()
    // #ifdef MP-WEIXIN
    uni.switchTab({ url: PROFILE_PATH, fail: () => uni.reLaunch({ url: PROFILE_PATH }) })
    // #endif
    // #ifndef MP-WEIXIN
    uni.reLaunch({ url: PROFILE_PATH })
    // #endif
  }
}
