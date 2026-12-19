import { describe, expect, it } from 'vitest'
import { buddyGridColumns, describeBuddyAction, describeBuddyCardStatus } from '@/domain/buddy/page'

const free = { id: 'robot', acquisition: 'free' as const, pricePoints: 0, available: true }
const paid = { id: 'tapir', acquisition: 'redeem' as const, pricePoints: 60, available: true }
const closed = { id: 'fox', acquisition: 'redeem' as const, pricePoints: 80, available: false }

function ownership(options: { current?: string | null, owned?: string[], balance?: number | null } = {}) {
  return {
    currentBuddyId: options.current ?? null,
    ownedIds: new Set(options.owned ?? []),
    balance: options.balance === undefined ? 57 : options.balance,
  }
}

describe('buddy stage action', () => {
  it('shows the current buddy as a state, not an action', () => {
    expect(describeBuddyAction(free, ownership({ current: 'robot', owned: ['robot'] })))
      .toEqual({ kind: 'current', label: '当前伙伴', disabled: true })
  })

  it('lets an owned buddy become the current one', () => {
    expect(describeBuddyAction(paid, ownership({ current: 'robot', owned: ['robot', 'tapir'] })))
      .toEqual({ kind: 'select', label: '设为当前伙伴', disabled: false })
  })

  it('offers a free buddy for free', () => {
    expect(describeBuddyAction(free, ownership())).toEqual({ kind: 'claim', label: '免费领取', disabled: false })
  })

  it('names the price when the balance covers it', () => {
    expect(describeBuddyAction(paid, ownership({ balance: 60 })))
      .toEqual({ kind: 'redeem', label: '用 60 积分兑换', disabled: false })
  })

  it('says how many points are missing instead of suggesting the balance is enough', () => {
    expect(describeBuddyAction(paid, ownership({ balance: 57 })))
      .toEqual({ kind: 'short', label: '还差 3 积分', disabled: true })
  })

  it('leaves the check to the Server while the balance is unknown', () => {
    expect(describeBuddyAction(paid, ownership({ balance: null })).kind).toBe('redeem')
  })

  it('keeps unavailable buddies closed unless already owned', () => {
    expect(describeBuddyAction(closed, ownership({ balance: 500 })))
      .toEqual({ kind: 'unavailable', label: '暂未开放', disabled: true })
    expect(describeBuddyAction(closed, ownership({ owned: ['fox'] })).kind).toBe('select')
  })
})

describe('buddy thumbnail status', () => {
  it.each([
    ['the current buddy', free, ownership({ current: 'robot', owned: ['robot'] }), { tone: 'current', text: '当前伙伴' }],
    ['an owned buddy', paid, ownership({ owned: ['tapir'] }), { tone: 'owned', text: '已拥有' }],
    ['a free buddy', free, ownership(), { tone: 'plain', text: '免费' }],
    ['a priced buddy', paid, ownership(), { tone: 'plain', text: '60 积分' }],
    ['an unavailable buddy', closed, ownership(), { tone: 'plain', text: '暂未开放' }],
  ])('describes %s', (_, item, owned, expected) => {
    expect(describeBuddyCardStatus(item, owned)).toEqual(expected)
  })
})

describe('buddy grid', () => {
  it('fits thumbnails of at least 104px to the width', () => {
    expect(buddyGridColumns(358)).toBe(3)
    expect(buddyGridColumns(408)).toBe(3)
    expect(buddyGridColumns(500)).toBe(4)
  })

  it('never drops below two columns on narrow screens', () => {
    expect(buddyGridColumns(288)).toBe(2)
    expect(buddyGridColumns(180)).toBe(2)
  })
})
