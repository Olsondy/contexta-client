import type { WordbookId } from '@/domain/wordbooks'

/**
 * Every lock prompt goes through here (Client ADR 0043 §2–3): the home unlock card, the wordbook
 * detail access card and locked saved or resumable words. They open the purchase page for that
 * wordbook; redemption is the "已有兑换码？去兑换" link at its bottom.
 */
export const WORDBOOK_UNLOCK_ACTION = '解锁全部词'

/** `replace` swaps the current page out, for a page that cannot show a locked word at all. */
export function openWordbookUnlock(wordbookId?: WordbookId | null, options: { replace?: boolean } = {}) {
  const query = wordbookId ? `?wordbook=${encodeURIComponent(wordbookId)}` : ''
  const url = `/pages/purchase/index${query}`
  if (options.replace)
    uni.redirectTo({ url })
  else
    uni.navigateTo({ url })
}

/** Profile and the account archive open the membership-only purchase page (Client ADR 0043 §3). */
export function openMembershipPurchase() {
  uni.navigateTo({ url: '/pages/purchase/index' })
}
