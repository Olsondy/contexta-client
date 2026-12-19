import type { WordbookEntitlement } from '@/domain/entitlements'
import type { WordbookId } from '@/domain/wordbooks'

/**
 * Store (Client ADR 0043 §3, Server ADR 0104 §4): a wordbook buyout (permanent) and the quarterly and
 * yearly memberships. Prices and availability come from the Server; nothing here is hard-coded.
 */
export type StoreProductKind = 'wordbook' | 'quarterly' | 'yearly'
export type StoreUnavailableReason = 'owned' | 'membership_active' | 'pending_order' | 'unavailable'

export interface StoreProduct {
  productId: string
  kind: StoreProductKind
  priceFen: number
  durationDays: number | null
  purchasable: boolean
  reason: StoreUnavailableReason | null
  /** The price this product switches to at `priceSwitchAt`; both null when no switch is scheduled. */
  regularPriceFen: number | null
  priceSwitchAt: string | null
}

/** Parameters handed to `wx.requestVirtualPayment` exactly as the Server signed them. */
export interface StorePayment {
  orderId: string
  mode: 'short_series_goods'
  signData: string
  paySig: string
  signature: string
}

export type StoreOrderStatus = 'created' | 'paid' | 'granted' | 'failed' | 'closed'

export interface StoreOrder {
  orderId: string
  status: StoreOrderStatus
  /** Only a `granted` order carries the entitlement it opened. */
  entitlement: WordbookEntitlement | null
  /** Medals this order granted. Every read of the same order repeats them; celebrate each once. */
  badgesGranted: string[]
}

export type StoreFailureReason = 'unavailable' | 'owned' | 'membership_active' | 'pending_order' | 'signing_failed'

export class StoreError extends Error {
  constructor(readonly reason: StoreFailureReason) {
    super(reason)
    this.name = 'StoreError'
  }
}

/** `2990` → `29.9`, `19900` → `199`: yuan without trailing zeros. */
export function formatPrice(priceFen: number): string {
  return String(Number((priceFen / 100).toFixed(2)))
}

/** The membership's price per month, one decimal at most: yearly 199 → `16.6`, quarterly 69 → `23`. */
export function monthlyPrice(product: Pick<StoreProduct, 'kind' | 'priceFen'>): string | null {
  const months = product.kind === 'yearly' ? 12 : product.kind === 'quarterly' ? 3 : 0
  return months ? String(Number((product.priceFen / months / 100).toFixed(1))) : null
}

/** How much a year costs less than four quarters, in whole percent; null when it is not cheaper. */
export function yearlySaving(yearly: StoreProduct | undefined, quarterly: StoreProduct | undefined): number | null {
  if (!yearly || !quarterly)
    return null
  const saving = Math.round((1 - yearly.priceFen / (quarterly.priceFen * 4)) * 100)
  return saving > 0 ? saving : null
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * The scheduled price change shown under a plan (pricing rules: a launch price names the regular price
 * and when it returns). The time left is counted from now, never fixed text, so it stays true on every
 * day of the launch: 60 days or more read as about N months (nearest month), fewer as days.
 * Memberships say 首发价; a wordbook's price tier just names its next price. Null when nothing is
 * scheduled or the switch has already passed.
 */
export function describePriceSwitch(product: StoreProduct, now: Date): string | null {
  if (product.regularPriceFen === null || !product.priceSwitchAt)
    return null
  const left = new Date(product.priceSwitchAt).getTime() - now.getTime()
  if (Number.isNaN(left) || left <= 0)
    return null
  const days = Math.ceil(left / DAY_MS)
  const when = days >= 60 ? `约 ${Math.round(days / 30)} 个月后` : `${days} 天后`
  const price = `¥${formatPrice(product.regularPriceFen)}`
  return product.kind === 'wordbook' ? `${when}调整为 ${price}` : `首发价，${when}恢复 ${price}`
}

export type WordbookAccessReason = Extract<StoreUnavailableReason, 'owned' | 'membership_active'>

/**
 * Why this wordbook needs no purchase. The catalog says so on the wordbook item, but a paid wordbook
 * without a price tier has no item at all, so the learner's entitlements decide then.
 */
export function describeWordbookAccess(
  products: readonly StoreProduct[],
  entitlements: readonly WordbookEntitlement[],
  wordbookId: WordbookId,
  now: Date,
): WordbookAccessReason | null {
  const book = products.find(item => item.kind === 'wordbook')
  if (book)
    return book.reason === 'owned' || book.reason === 'membership_active' ? book.reason : null
  if (entitlements.some(item => item.scope.type === 'wordbook' && item.scope.wordbookId === wordbookId))
    return 'owned'
  const active = entitlements.some(item => item.scope.type === 'allPaid'
    && new Date(item.startsAt) <= now
    && (!item.expiresAt || new Date(item.expiresAt) > now))
  return active ? 'membership_active' : null
}

export type PurchaseEntry = 'wordbook' | 'membership'

export interface PurchaseOptions {
  /** This wordbook's buyout, only when it can be bought now; otherwise the page shows memberships only. */
  book: StoreProduct | null
  /** Yearly first, then quarterly. */
  memberships: StoreProduct[]
  /** A paid order is still being confirmed: no buy button, so nobody pays twice. */
  pending: boolean
  defaultProductId: string | null
  saving: number | null
}

/**
 * What the purchase page offers. From a lock prompt the wordbook leads and is preselected; from Profile,
 * or when the wordbook cannot be sold alone, the yearly membership is.
 */
export function describePurchaseOptions(products: readonly StoreProduct[], entry: PurchaseEntry): PurchaseOptions {
  const book = entry === 'wordbook'
    ? products.find(item => item.kind === 'wordbook' && item.purchasable) ?? null
    : null
  const yearly = products.find(item => item.kind === 'yearly' && (item.purchasable || item.reason === 'pending_order'))
  const quarterly = products.find(item => item.kind === 'quarterly' && (item.purchasable || item.reason === 'pending_order'))
  const memberships = [yearly, quarterly].filter((item): item is StoreProduct => Boolean(item))
  return {
    book,
    memberships,
    pending: products.some(item => item.reason === 'pending_order'),
    defaultProductId: book?.productId ?? memberships[0]?.productId ?? null,
    saving: yearlySaving(yearly, quarterly),
  }
}
