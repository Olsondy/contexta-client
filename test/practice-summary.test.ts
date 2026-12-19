import { describe, expect, it } from 'vitest'
import { describePracticeSummary } from '../src/domain/practice-summary'

function growth(overrides: Partial<{ current: number, longest: number, total: number, last: string | null, learned: number }> = {}) {
  return {
    daily: { date: '2026-10-11' },
    learnedWordCount: overrides.learned,
    practiceDays: {
      currentStreak: overrides.current ?? 3,
      longestStreak: overrides.longest ?? 7,
      totalDays: overrides.total ?? 9,
      lastCompletedDate: overrides.last === undefined ? '2026-10-10' : overrides.last,
    },
  }
}

describe('practice summary', () => {
  it('adds the Server\'s account-wide count of completed words', () => {
    const summary = describePracticeSummary(growth({ learned: 44 }))

    expect(summary.learnedWords).toBe(44)
    expect(summary.line).toBe('连续 3 天 · 累计练习 9 天 · 学完 44 词')
  })

  it('leaves completed words out until the Server reports them', () => {
    const summary = describePracticeSummary(growth())

    expect(summary.learnedWords).toBeNull()
    expect(summary.line).toBe('连续 3 天 · 累计练习 9 天')
    expect(summary.label).not.toContain('完整学完')
  })

  it('says whether today already counts towards the streak', () => {
    expect(describePracticeSummary(growth({ last: '2026-10-11' })).streakStatus).toBe('今天已计入')
    expect(describePracticeSummary(growth({ last: '2026-10-10' })).streakStatus).toBe('今天学完一组可续上')
    expect(describePracticeSummary(growth({ current: 0, last: null })).streakStatus).toBe('学完一组重新计数')
  })
})
