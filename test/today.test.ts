import type { GoalPlan } from '../src/domain/goal-plan'
import { describe, expect, it } from 'vitest'
import { describeTodayCards, describeTodayGoal, describeTodayPlanGoal, describeTodayWordbooks, formatTodayDate, litArcSegments } from '../src/domain/today'

function daily(handled: number, goal: number | null, reached = goal !== null && handled >= goal) {
  return { date: '2026-10-11', handledQuestionCount: handled, goalQuestionCount: goal, goalReached: reached }
}

describe('today arc', () => {
  it('lights the rounded share of the goal', () => {
    expect(litArcSegments(4, 10)).toBe(4)
    expect(litArcSegments(5, 10)).toBe(6)
    expect(litArcSegments(10, 10)).toBe(11)
  })

  it('lights at least one segment once anything was practised and never more than all', () => {
    expect(litArcSegments(1, 100)).toBe(1)
    expect(litArcSegments(12, 10)).toBe(11)
  })

  it('stays dark without a goal or before the first question', () => {
    expect(litArcSegments(4, null)).toBe(0)
    expect(litArcSegments(0, 10)).toBe(0)
  })
})

describe('today goal', () => {
  it('says what is left while the goal is open', () => {
    const goal = describeTodayGoal(daily(4, 10))

    expect(goal).toMatchObject({ state: 'open', litSegments: 4, hint: '还差 6 题', entryText: '每天 10 题 · 调整' })
  })

  it('keeps the real count past the goal', () => {
    const goal = describeTodayGoal(daily(12, 10))

    expect(goal).toMatchObject({ state: 'reached', litSegments: 11, handled: 12, hint: '今天的目标，达成啦' })
  })

  it('takes the reached state from the Server, not from the counts', () => {
    expect(describeTodayGoal(daily(10, 10, false)).state).toBe('open')
  })

  it('offers to set a goal when none is set', () => {
    const goal = describeTodayGoal(daily(4, null))

    expect(goal).toMatchObject({ state: 'no-goal', litSegments: 0, entryText: '设置每日目标' })
    expect(goal.label).toBe('今日已练 4 题，还没有设置每日目标')
  })
})

describe('today facts', () => {
  it('formats the date with its weekday', () => {
    expect(formatTodayDate('2026-10-11')).toBe('10 月 11 日 · 周日')
    expect(formatTodayDate('')).toBe('')
  })
})

describe('three-part today arc', () => {
  const plan: GoalPlan = {
    onboarding: 'completed',
    enabled: true,
    date: '2026-10-30',
    timezone: 'Asia/Shanghai',
    targets: { questions: 10, minutes: 15, words: 3 },
    progress: { questions: 12, seconds: 449, words: 1 },
    achievement: null,
    satisfied: false,
  }

  it('averages capped ratios and skips completed questions in the center', () => {
    expect(describeTodayPlanGoal(plan)).toMatchObject({
      percentage: 61,
      litSegments: 7,
      state: 'open',
      caption: '练习时间',
      valueText: '7',
      handled: 7,
      goal: 15,
      unit: '分钟',
      hint: '还差 8 分钟',
    })
  })

  it('gives each dimension one third and never lets excess questions replace another target', () => {
    const half = { ...plan, progress: { questions: 10, seconds: 450, words: 0 } }
    expect(describeTodayPlanGoal(half).percentage).toBe(50)
    expect(describeTodayPlanGoal({ ...half, progress: { ...half.progress, questions: 100 } }).percentage).toBe(50)
  })

  it('prioritizes unfinished questions, then time, then words', () => {
    expect(describeTodayPlanGoal({ ...plan, progress: { questions: 4, seconds: 900, words: 3 } })).toMatchObject({ focusKey: 'questions', caption: '答题进度', valueText: '4', goal: 10, hint: '还差 6 题' })
    expect(describeTodayPlanGoal(plan)).toMatchObject({ focusKey: 'minutes', caption: '练习时间' })
    expect(describeTodayPlanGoal({ ...plan, progress: { ...plan.progress, seconds: 900 } })).toMatchObject({ focusKey: 'words', caption: '完成词数', valueText: '1', goal: 3, hint: '还差 2 词' })
  })

  it('includes confirmed sub-minute time without rounding the central time count up', () => {
    expect(describeTodayPlanGoal({ ...plan, targets: { questions: 10, minutes: 1, words: 3 }, progress: { questions: 10, seconds: 30, words: 0 } })).toMatchObject({ percentage: 50, caption: '练习时间', valueText: '0', goal: 1, hint: '还差 1 分钟' })
  })

  it('does not fill the last segment or round up to 100 percent before every target is met', () => {
    expect(describeTodayPlanGoal({ ...plan, progress: { questions: 10, seconds: 899, words: 3 } })).toMatchObject({ percentage: 99, litSegments: 10, state: 'open', caption: '练习时间' })
    expect(describeTodayPlanGoal({ ...plan, progress: { questions: 0, seconds: 0, words: 0 } })).toMatchObject({ percentage: 0, litSegments: 0 })
  })

  it('shows an achievement instead of a completed dimension once all targets are met', () => {
    expect(describeTodayPlanGoal({ ...plan, satisfied: true, progress: { questions: 12, seconds: 1000, words: 4 }, achievement: { at: '2026-10-30T04:00:00Z', reason: 'practice' } })).toMatchObject({ focusKey: null, percentage: 100, litSegments: 11, state: 'reached', caption: '今日目标', valueText: '已达成', goal: null, unit: '' })
  })

  it('stays dark and shows disabled status when the goal is turned off', () => {
    expect(describeTodayPlanGoal({ ...plan, enabled: false })).toMatchObject({ percentage: 0, valueText: '已关闭', goal: null, state: 'no-goal', litSegments: 0 })
  })

  it('uses current targets after an earlier achievement and keeps the historical achievement distinct', () => {
    const raised: GoalPlan = { ...plan, achievement: { at: '2026-10-30T04:00:00Z', reason: 'practice' } }
    expect(describeTodayPlanGoal(raised)).toMatchObject({ state: 'open', percentage: 61, litSegments: 7, caption: '练习时间' })
    expect(describeTodayPlanGoal(raised).label).toContain('今日已达成 · 当前目标已调整')
    expect(raised.achievement).not.toBeNull()
  })
})

describe('today summary', () => {
  const summary = {
    handledQuestionCount: 12,
    xpGranted: 46,
    pointsGranted: 3,
    wordbooks: [
      { wordbookId: 'reading', name: '学术阅读词汇', handledQuestionCount: 0, completedWordCount: 1, xpGranted: 0, pointsGranted: 1, lastActivityAt: '2026-09-13T03:10:00.000Z' },
      { wordbookId: 'core', name: '核心词汇', handledQuestionCount: 12, completedWordCount: 1, xpGranted: 46, pointsGranted: 2, lastActivityAt: '2026-09-13T02:42:00.000Z' },
    ],
  }

  it('shows points, XP and the uncapped question total', () => {
    expect(describeTodayCards(daily(12, 10), summary).map(card => [card.label, card.value])).toEqual([
      ['积分', '+3'],
      ['XP', '+46'],
      ['总题数', '12'],
    ])
  })

  it('keeps only the question total without the Server\'s summary', () => {
    expect(describeTodayCards(daily(4, 10), null).map(card => [card.label, card.value])).toEqual([['总题数', '4']])
  })

  it('lists practised wordbooks in the Server\'s order with device-local times', () => {
    const localSummary = { ...summary, wordbooks: summary.wordbooks.map(item => ({ ...item, lastActivityAt: new Date(2026, 9, 11, 10, 42).toISOString() })) }
    const rows = describeTodayWordbooks(localSummary, [{ id: 'core', coverUrl: 'https://cdn.example/core.png' }])

    expect(rows.map(row => row.name)).toEqual(['学术阅读词汇', '核心词汇'])
    expect(rows[1]).toMatchObject({ coverUrl: 'https://cdn.example/core.png', lastActivity: '最近练习 10:42', questions: 12 })
    expect(rows[1].facts).toEqual([{ label: '学完', value: '1 词' }, { label: 'XP', value: '+46' }, { label: '积分', value: '+2' }])

    const titled = describeTodayWordbooks(localSummary, [{ id: 'core', coverUrl: 'https://cdn.example/core.png', thumbnailUrl: 'https://cdn.example/core-thumb.png' }])
    expect(titled[1].coverUrl).toBe('https://cdn.example/core-thumb.png')
  })

  it('shows a wordbook that left the account\'s list by name only', () => {
    const rows = describeTodayWordbooks(summary, [])

    expect(rows[0]).toMatchObject({ name: '学术阅读词汇', coverUrl: null, questions: 0 })
  })

  it('has no rows on a day without practice', () => {
    expect(describeTodayWordbooks({ ...summary, wordbooks: [] }, [])).toEqual([])
  })
})
