import type { WordbookEntitlement } from '../src/domain/entitlements'
import type { StoreProduct } from '../src/domain/store'
import { describe, expect, it } from 'vitest'
import { describePriceSwitch, describePurchaseOptions, describeWordbookAccess, formatPrice, monthlyPrice, yearlySaving } from '../src/domain/store'

function product(kind: StoreProduct['kind'], priceFen: number, extra: Partial<StoreProduct> = {}): StoreProduct {
  return {
    productId: `p-${kind}`,
    kind,
    priceFen,
    durationDays: kind === 'yearly' ? 365 : kind === 'quarterly' ? 90 : null,
    purchasable: true,
    reason: null,
    regularPriceFen: null,
    priceSwitchAt: null,
    ...extra,
  }
}

describe('store prices', () => {
  it('reads fen as yuan without trailing zeros and per month for memberships', () => {
    expect(formatPrice(2990)).toBe('29.9')
    expect(formatPrice(19900)).toBe('199')
    expect(formatPrice(1990)).toBe('19.9')
    expect(monthlyPrice(product('yearly', 19900))).toBe('16.6')
    expect(monthlyPrice(product('quarterly', 6900))).toBe('23')
    expect(monthlyPrice(product('wordbook', 2990))).toBeNull()
  })

  it('names the yearly saving against four quarters only when it is cheaper', () => {
    expect(yearlySaving(product('yearly', 19900), product('quarterly', 6900))).toBe(28)
    expect(yearlySaving(product('yearly', 30000), product('quarterly', 6900))).toBeNull()
    expect(yearlySaving(undefined, product('quarterly', 6900))).toBeNull()
  })
})

describe('purchase options', () => {
  const all = [product('wordbook', 2990), product('quarterly', 6900), product('yearly', 19900)]

  it('leads with the wordbook from a lock prompt and with the yearly membership from Profile', () => {
    const fromLock = describePurchaseOptions(all, 'wordbook')
    expect(fromLock.book?.productId).toBe('p-wordbook')
    expect(fromLock.memberships.map(item => item.kind)).toEqual(['yearly', 'quarterly'])
    expect(fromLock.defaultProductId).toBe('p-wordbook')
    const fromProfile = describePurchaseOptions(all, 'membership')
    expect(fromProfile.book).toBeNull()
    expect(fromProfile.defaultProductId).toBe('p-yearly')
  })

  it('drops a wordbook that cannot be bought now and stops buying while a payment is confirmed', () => {
    const unavailable = describePurchaseOptions([product('wordbook', 2990, { purchasable: false, reason: 'unavailable' }), ...all.slice(1)], 'wordbook')
    expect(unavailable.book).toBeNull()
    expect(unavailable.defaultProductId).toBe('p-yearly')
    const pending = describePurchaseOptions([product('wordbook', 2990), product('quarterly', 6900), product('yearly', 19900, { purchasable: false, reason: 'pending_order' })], 'membership')
    expect(pending.pending).toBe(true)
    expect(pending.memberships.map(item => item.kind)).toEqual(['yearly', 'quarterly'])
  })
})

describe('scheduled price switches', () => {
  const now = new Date('2026-12-15T04:00:00Z')
  const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString()

  it('counts the time left: about N months from 60 days, days below that', () => {
    expect(describePriceSwitch(product('yearly', 19900, { regularPriceFen: 29900, priceSwitchAt: inDays(91) }), now)).toBe('首发价，约 3 个月后恢复 ¥299')
    expect(describePriceSwitch(product('yearly', 19900, { regularPriceFen: 29900, priceSwitchAt: inDays(88.5) }), now)).toBe('首发价，约 3 个月后恢复 ¥299')
    expect(describePriceSwitch(product('quarterly', 6900, { regularPriceFen: 9900, priceSwitchAt: inDays(60) }), now)).toBe('首发价，约 2 个月后恢复 ¥99')
    expect(describePriceSwitch(product('quarterly', 6900, { regularPriceFen: 9900, priceSwitchAt: inDays(45) }), now)).toBe('首发价，45 天后恢复 ¥99')
    expect(describePriceSwitch(product('yearly', 19900, { regularPriceFen: 29900, priceSwitchAt: inDays(0.2) }), now)).toBe('首发价，1 天后恢复 ¥299')
    expect(describePriceSwitch(product('wordbook', 2990, { regularPriceFen: 3990, priceSwitchAt: inDays(5) }), now)).toBe('5 天后调整为 ¥39.9')
  })

  it('says nothing when no switch is scheduled or it has passed', () => {
    expect(describePriceSwitch(product('yearly', 19900), now)).toBeNull()
    expect(describePriceSwitch(product('yearly', 19900, { regularPriceFen: 29900, priceSwitchAt: inDays(-1) }), now)).toBeNull()
  })
})

describe('wordbook access without a catalog item', () => {
  const now = new Date('2026-12-15T00:00:00Z')
  function entitlement(scope: WordbookEntitlement['scope'], expiresAt: string | null): WordbookEntitlement {
    return { entitlementId: 'e', scope, startsAt: '2026-12-01T00:00:00Z', expiresAt, durationDays: expiresAt ? 90 : null, source: 'purchase' }
  }
  const memberships = [product('quarterly', 6900), product('yearly', 19900)]

  it('trusts the wordbook item when the catalog has one', () => {
    expect(describeWordbookAccess([product('wordbook', 2990, { purchasable: false, reason: 'owned' })], [], 'toefl', now)).toBe('owned')
    expect(describeWordbookAccess([product('wordbook', 2990)], [entitlement({ type: 'allPaid' }, '2027-03-01T00:00:00Z')], 'toefl', now)).toBeNull()
  })

  it('falls back to entitlements when a wordbook without a price tier has no item', () => {
    expect(describeWordbookAccess(memberships, [entitlement({ type: 'wordbook', wordbookId: 'toefl', wordbookTitle: '托福' }, null)], 'toefl', now)).toBe('owned')
    expect(describeWordbookAccess(memberships, [entitlement({ type: 'allPaid' }, '2027-03-01T00:00:00Z')], 'toefl', now)).toBe('membership_active')
    expect(describeWordbookAccess(memberships, [entitlement({ type: 'allPaid' }, '2026-12-10T00:00:00Z')], 'toefl', now)).toBeNull()
    expect(describeWordbookAccess(memberships, [entitlement({ type: 'wordbook', wordbookId: 'ielts', wordbookTitle: '雅思' }, null)], 'toefl', now)).toBeNull()
  })
})

describe('virtual payment results', () => {
  it('tells a cancel and a price mismatch apart from other failures', async () => {
    const { readVirtualPaymentFailure } = await import('../src/adapters/virtual-payment')
    expect(readVirtualPaymentFailure({ errCode: -2 })).toBe('cancelled')
    expect(readVirtualPaymentFailure({ errMsg: 'requestVirtualPayment:fail cancel' })).toBe('cancelled')
    expect(readVirtualPaymentFailure({ errCode: -15013 })).toBe('unavailable')
    expect(readVirtualPaymentFailure({ errCode: -1, errMsg: 'requestVirtualPayment:fail' })).toBe('failed')
    expect(readVirtualPaymentFailure(undefined)).toBe('failed')
  })
})
