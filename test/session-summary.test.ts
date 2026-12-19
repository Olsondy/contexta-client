import type { SessionSummaryInput } from '../src/domain/session-summary'
import { describe, expect, it } from 'vitest'
import { createForegroundClock, formatPracticeDuration, summarizeCompletedSession } from '../src/domain/session-summary'
import { badgeCatalog } from './helpers/badges'

const daily = { goalQuestionCount: null, handledQuestionCount: 6, goalReached: false }

function input(overrides: Partial<SessionSummaryInput> = {}): SessionSummaryInput {
  return {
    purpose: 'practice',
    word: 'prized',
    questionTotal: 5,
    foregroundMs: 372_000,
    reward: {
      sessionXpGranted: 12,
      completionPointsGranted: 3,
      badgesGranted: [],
      daily,
    },
    growth: {
      daily,
      practiceDays: { currentStreak: 4 },
      badgeCatalog,
    },
    ...overrides,
  }
}

const factKeys = (summary: ReturnType<typeof summarizeCompletedSession>) => summary.facts.map(fact => fact.key)

describe('completed session summary', () => {
  it('summarizes a first practice completion with the confirmed grants', () => {
    const summary = summarizeCompletedSession(input())

    expect(summary.title).toBe('prized 已完整学完')
    expect(summary.status).toBe('已完整学完')
    expect(summary.copy).toBe('5 道基础练习已经完成，这个单词已计入完整学完进度。')
    expect(summary.facts).toEqual([
      { key: 'time', label: '练习时长', value: '6 分 12 秒', note: '短训练参考 5–10 分钟' },
      { key: 'xp', label: '本次 XP', value: '+12' },
      { key: 'points', label: '首次完成积分', value: '+3' },
      { key: 'streak', label: '连续练习', value: '4 天' },
    ])
  })

  it('never implies first-completion points for a repeat practice or a review', () => {
    const repeat = summarizeCompletedSession(input({
      reward: { sessionXpGranted: 4, completionPointsGranted: 0, badgesGranted: [], daily },
    }))
    const review = summarizeCompletedSession(input({ purpose: 'review' }))

    expect(factKeys(repeat)).not.toContain('points')
    expect(factKeys(review)).not.toContain('points')
    expect(review.title).toBe('prized 复习已完成')
    expect(review.status).toBe('复习已完成')
    expect(review.copy).toBe('当前需要复习的题目已经处理完，可以返回继续选词。')
  })

  it('hides XP and points when neither reward was granted', () => {
    const summary = summarizeCompletedSession(input({
      reward: { sessionXpGranted: 0, completionPointsGranted: 0, badgesGranted: [], daily },
    }))

    expect(factKeys(summary)).not.toContain('xp')
    expect(factKeys(summary)).not.toContain('points')
  })

  it('keeps granted points visible when XP is zero', () => {
    const summary = summarizeCompletedSession(input({
      reward: { sessionXpGranted: 0, completionPointsGranted: 3, badgesGranted: [], daily },
    }))
    expect(factKeys(summary)).not.toContain('xp')
    expect(summary.facts.find(fact => fact.key === 'points')?.value).toBe('+3')
  })

  it('shows no grants at all when the completing reward is unknown', () => {
    const summary = summarizeCompletedSession(input({ reward: null }))

    expect(factKeys(summary)).toEqual(['time', 'streak'])
  })

  it('omits the streak until the account overview is available', () => {
    expect(factKeys(summarizeCompletedSession(input({ growth: null })))).toEqual(['time', 'xp', 'points'])
    expect(factKeys(summarizeCompletedSession(input({
      growth: { daily, practiceDays: { currentStreak: 0 } },
    })))).not.toContain('streak')
  })

  it('lists the badges this completion granted', () => {
    const summary = summarizeCompletedSession(input({
      reward: { sessionXpGranted: 12, completionPointsGranted: 3, badgesGranted: ['firstWordCompletion', 'sevenPracticeDays'], daily },
    }))

    expect(summary.facts.at(-1)).toEqual({ key: 'badges', label: '新勋章', value: '点亮第一词、七日同行' })
  })
})

describe('practice duration', () => {
  it.each([
    [0, '0 秒'],
    [42_900, '42 秒'],
    [60_000, '1 分'],
    [372_000, '6 分 12 秒'],
    [3_725_000, '62 分 5 秒'],
  ])('formats %i ms as %s', (ms, text) => {
    expect(formatPracticeDuration(ms)).toBe(text)
  })
})

describe('foreground clock', () => {
  it('counts only the foreground time between pauses', () => {
    const clock = createForegroundClock()
    clock.resume(1_000)
    clock.pause(61_000)
    clock.resume(3_600_000)
    expect(clock.elapsed(3_630_000)).toBe(90_000)
    clock.pause(3_630_000)
    expect(clock.elapsed(9_999_999)).toBe(90_000)
  })

  it('ignores repeated resumes and pauses', () => {
    const clock = createForegroundClock()
    clock.pause(500)
    clock.resume(1_000)
    clock.resume(5_000)
    clock.pause(11_000)
    clock.pause(20_000)
    expect(clock.elapsed(30_000)).toBe(10_000)
  })

  it('never goes backwards when the device clock does', () => {
    const clock = createForegroundClock()
    clock.resume(10_000)
    clock.pause(4_000)
    expect(clock.elapsed(4_000)).toBe(0)
  })

  describe('level-up', () => {
    const completing = { sessionXpGranted: 14, completionPointsGranted: 0, badgesGranted: [], daily }

    it('adds one line when the session crossed a level', () => {
      const summary = summarizeCompletedSession(input({ reward: { ...completing, sessionLevelUp: { from: 4, to: 5 } } }))

      expect(summary.facts.find(fact => fact.key === 'level')).toEqual({ key: 'level', label: '等级', value: '升到 Lv 5' })
    })

    it('adds nothing without a level-up or when the level is unknown', () => {
      expect(summarizeCompletedSession(input({ reward: { ...completing, sessionLevelUp: null } })).facts.some(fact => fact.key === 'level')).toBe(false)
      expect(summarizeCompletedSession(input({ reward: completing })).facts.some(fact => fact.key === 'level')).toBe(false)
    })
  })
})
