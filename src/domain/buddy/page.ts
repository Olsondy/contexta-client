// Pure decisions behind the buddy page: the stage's one action, each thumbnail's status line and how
// many thumbnails fit on a row. Amounts only ever come from the catalog and the Server's balance.

interface BuddyItem {
  id: string
  acquisition: 'free' | 'redeem'
  pricePoints: number
  available: boolean
}

interface BuddyOwnership {
  currentBuddyId: string | null
  ownedIds: ReadonlySet<string>
  /** Confirmed points balance; null while unknown. */
  balance: number | null
}

export type BuddyActionKind = 'current' | 'select' | 'claim' | 'redeem' | 'short' | 'unavailable'

export interface BuddyAction {
  kind: BuddyActionKind
  label: string
  disabled: boolean
}

/**
 * The stage's single action for the selected buddy. A redemption the balance cannot cover says how
 * many points are missing and stays disabled, so the button never suggests the balance is enough.
 */
export function describeBuddyAction(item: BuddyItem, ownership: BuddyOwnership): BuddyAction {
  if (ownership.currentBuddyId === item.id)
    return { kind: 'current', label: '当前伙伴', disabled: true }
  if (ownership.ownedIds.has(item.id))
    return { kind: 'select', label: '设为当前伙伴', disabled: false }
  if (!item.available)
    return { kind: 'unavailable', label: '暂未开放', disabled: true }
  if (item.acquisition === 'free')
    return { kind: 'claim', label: '免费领取', disabled: false }
  if (ownership.balance !== null && ownership.balance < item.pricePoints)
    return { kind: 'short', label: `还差 ${item.pricePoints - ownership.balance} 积分`, disabled: true }
  return { kind: 'redeem', label: `用 ${item.pricePoints} 积分兑换`, disabled: false }
}

export interface BuddyCardStatus {
  tone: 'current' | 'owned' | 'plain'
  text: string
}

/** The status line under a thumbnail: only what the buddy is, never an action. */
export function describeBuddyCardStatus(item: BuddyItem, ownership: Pick<BuddyOwnership, 'currentBuddyId' | 'ownedIds'>): BuddyCardStatus {
  if (ownership.currentBuddyId === item.id)
    return { tone: 'current', text: '当前伙伴' }
  if (ownership.ownedIds.has(item.id))
    return { tone: 'owned', text: '已拥有' }
  if (!item.available)
    return { tone: 'plain', text: '暂未开放' }
  return { tone: 'plain', text: item.acquisition === 'free' ? '免费' : `${item.pricePoints} 积分` }
}

export const BUDDY_THUMB_MIN_WIDTH = 104
export const BUDDY_GRID_GAP = 12
const BUDDY_GRID_MIN_COLUMNS = 2

/** Columns that keep every thumbnail at least 104px wide in the given content width. */
export function buddyGridColumns(contentWidth: number): number {
  const fit = Math.floor((contentWidth + BUDDY_GRID_GAP) / (BUDDY_THUMB_MIN_WIDTH + BUDDY_GRID_GAP))
  return Math.max(BUDDY_GRID_MIN_COLUMNS, fit)
}
