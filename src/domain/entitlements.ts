import type { WordbookId } from '@/domain/wordbooks'

/**
 * Wordbook entitlements (Client ADR 0043 §3, Server ADR 0104): a single wordbook forever, or a
 * quarterly (90 days) or yearly (365 days) membership covering every paid wordbook.
 */
export interface WordbookEntitlement {
  entitlementId: string
  scope: { type: 'wordbook', wordbookId: WordbookId, wordbookTitle: string } | { type: 'allPaid' }
  startsAt: string
  /** Null for a permanent wordbook. */
  expiresAt: string | null
  /** 90 or 365 for a membership, null for a permanent wordbook. */
  durationDays: number | null
  source: 'grant' | 'redemption' | 'purchase'
}

export interface EntitlementRedemption {
  entitlement: WordbookEntitlement
  /** Medals this redemption granted, such as the first yearly membership; empty on a replay. */
  badgesGranted: string[]
}

export type RedemptionFailureReason = 'invalid' | 'expired' | 'owned' | 'limited'

export class RedemptionError extends Error {
  constructor(readonly reason: RedemptionFailureReason) {
    super(reason)
    this.name = 'RedemptionError'
  }
}

/** Uppercase letters and digits without the look-alikes 0, O, 1 and I; the Server ignores case, spaces and hyphens. */
export const REDEMPTION_CODE_LENGTH = 12

export function normalizeRedemptionCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, REDEMPTION_CODE_LENGTH)
}

/** `K7QM4XRT9PHD` → `K7QM-4XRT-9PHD`, as the learner types. */
export function formatRedemptionCode(raw: string): string {
  return normalizeRedemptionCode(raw).match(/.{1,4}/g)?.join('-') ?? ''
}

export function membershipName(durationDays: number | null): string {
  if (durationDays === 365)
    return '年度会员'
  if (durationDays === 90)
    return '季度会员'
  return '会员'
}

export function entitlementName(entitlement: WordbookEntitlement): string {
  return entitlement.scope.type === 'allPaid' ? membershipName(entitlement.durationDays) : entitlement.scope.wordbookTitle
}

/** `2027-03-01T00:00:00Z` → `2027年3月1日`, on the device calendar. */
export function formatEntitlementDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime()))
    return ''
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

export function entitlementTerm(entitlement: Pick<WordbookEntitlement, 'expiresAt'>): string {
  return entitlement.expiresAt ? `${formatEntitlementDate(entitlement.expiresAt)}到期` : '永久'
}

export interface EntitlementRow {
  key: string
  title: string
  detail: string
}

/**
 * The learner's entitlements as the redemption page and the closure confirmation list them. Chained
 * memberships read as one row ending at the latest expiry; each permanent wordbook is its own row.
 */
export function describeEntitlements(entitlements: readonly WordbookEntitlement[]): EntitlementRow[] {
  const memberships = entitlements.filter(item => item.scope.type === 'allPaid' && item.expiresAt)
  const rows: EntitlementRow[] = []
  if (memberships.length) {
    const latest = memberships.reduce((last, item) => (
      Date.parse(item.expiresAt ?? '') > Date.parse(last.expiresAt ?? '') ? item : last
    ))
    rows.push({ key: 'membership', title: '会员', detail: `全部付费词本 · ${entitlementTerm(latest)}` })
  }
  for (const item of entitlements) {
    if (item.scope.type === 'wordbook')
      rows.push({ key: item.entitlementId, title: item.scope.wordbookTitle, detail: entitlementTerm(item) })
  }
  return rows
}

export interface MembershipStatus {
  /** "季度会员" / "年度会员"; plain "会员" when renewals mixed the two terms. */
  name: string
  /** The end of the whole chain, renewals included. */
  expiresAt: string
  /** `2027年1月18日到期`. */
  term: string
}

/**
 * The learner's membership right now, from the active entitlements the Server returns (renewals that
 * start later are part of the chain). Null when no membership covers the present.
 */
export function describeMembership(entitlements: readonly WordbookEntitlement[], now: Date): MembershipStatus | null {
  const memberships = entitlements.filter(item => (
    item.scope.type === 'allPaid' && item.expiresAt && Date.parse(item.expiresAt) > now.getTime()
  ))
  if (!memberships.some(item => Date.parse(item.startsAt) <= now.getTime()))
    return null
  const latest = memberships.reduce((last, item) => (
    Date.parse(item.expiresAt ?? '') > Date.parse(last.expiresAt ?? '') ? item : last
  ))
  const terms = new Set(memberships.map(item => item.durationDays))
  return {
    name: terms.size === 1 ? membershipName(latest.durationDays) : '会员',
    expiresAt: latest.expiresAt ?? '',
    term: entitlementTerm(latest),
  }
}

/** `2028年3月20日到期`: a renewal of `durationDays` extends the chain from its current end, as the Server grants it. */
export function renewalTerm(membership: Pick<MembershipStatus, 'expiresAt'>, durationDays: number): string {
  const end = Date.parse(membership.expiresAt)
  return Number.isNaN(end) ? '' : entitlementTerm({ expiresAt: new Date(end + durationDays * 86_400_000).toISOString() })
}
