import { describe, expect, it } from 'vitest'
import { formatBadgeDate } from '@/domain/growth-badges'

describe('badge date', () => {
  it('reads the local day a badge was earned', () => {
    expect(formatBadgeDate(new Date(2026, 8, 21, 9, 30).toISOString())).toBe('9 月 21 日')
  })

  it('stays empty for an unreadable date rather than inventing one', () => {
    expect(formatBadgeDate('not a date')).toBe('')
  })
})
