import { describe, expect, it } from 'vitest'
import {
  describeWeekQuestions,
  getFixtureRecentLearningActivity,
  getRecentLearningActivity,
} from '../src/domain/learning-activity'
import { getWordbookDefinition, wordbookDefinitions } from '../src/domain/wordbooks'

const completedTotal = (days: readonly { completedWordCount: number }[]) => days.reduce((total, day) => total + day.completedWordCount, 0)

describe('recent learning activity', () => {
  const referenceDate = new Date(2026, 7, 11, 12)

  it('always returns a deterministic seven-day window ending today', () => {
    const days = getFixtureRecentLearningActivity('toefl', referenceDate)

    expect(days).toHaveLength(7)
    expect(days.map(day => day.label)).toEqual(['三', '四', '五', '六', '日', '一', '今'])
    expect(days[0].accessibleLabel).toBe('6天前，周三')
    expect(days[6].accessibleLabel).toBe('今天')
  })

  it('provides both populated and empty fixture states', () => {
    expect(completedTotal(getFixtureRecentLearningActivity('ielts', referenceDate))).toBe(0)
    expect(completedTotal(getFixtureRecentLearningActivity('toefl', referenceDate))).toBe(7)
  })

  it('never reports more recent completions than the wordbook total', () => {
    for (const wordbook of wordbookDefinitions) {
      const recentTotal = completedTotal(
        getFixtureRecentLearningActivity(wordbook.id, referenceDate),
      )

      expect(recentTotal).toBeLessThanOrEqual(getWordbookDefinition(wordbook.id).completedWordCount)
    }
  })

  it('fills omitted server days and clamps invalid negative counts', () => {
    const days = getRecentLearningActivity([
      { date: '2026-08-11', completedWordCount: 3 },
      { date: '2026-08-09', completedWordCount: -2 },
    ], referenceDate)

    expect(days).toHaveLength(7)
    expect(days.map(day => day.completedWordCount)).toEqual([0, 0, 0, 0, 0, 0, 3])
  })
})

describe('seven-day questions chart', () => {
  const today = new Date(2026, 8, 13, 12)
  const days = ['07', '08', '09', '10', '11', '12', '13'].map(day => `2026-09-${day}`)
  const records = days.map((date, index) => ({
    date,
    completedWordCount: 0,
    handledQuestionCount: [0, 10, 4, 0, 10, 12, 5][index],
    goalReached: [null, true, false, null, true, true, false][index],
  }))

  it('counts questions and reached days as the Server reported them', () => {
    const chart = describeWeekQuestions(records, today, 10)

    expect(chart?.total).toBe(41)
    expect(chart?.reachedDays).toBe(3)
    expect(chart?.bars.map(bar => bar.reached)).toEqual([false, true, false, false, true, true, false])
  })

  it('never recomputes a day from today\'s goal', () => {
    const chart = describeWeekQuestions(records, today, 4)

    expect(chart?.bars[2]).toMatchObject({ count: 4, reached: false })
  })

  it('draws the read-only goal line only with a goal, scaled with the bars', () => {
    expect(describeWeekQuestions(records, today, 10)?.goalLineHeight).toBe(50)
    expect(describeWeekQuestions(records, today, null)?.goalLineHeight).toBeNull()
    expect(describeWeekQuestions(records, today, 20)?.goalLineHeight).toBe(60)
  })

  it('keeps empty days as stubs and quiet days visibly taller', () => {
    const chart = describeWeekQuestions(records.map((record, index) => ({ ...record, handledQuestionCount: index === 1 ? 1 : index === 6 ? 100 : 0 })), today, null)

    expect(chart?.bars[0].height).toBe(3)
    expect(chart?.bars[1].height).toBe(8)
    expect(chart?.bars[6].height).toBe(60)
  })

  it('gives up when any day has no question count, so the word chart stays', () => {
    expect(describeWeekQuestions(records.map((record, index) => index === 3 ? { ...record, handledQuestionCount: null } : record), today, 10)).toBeNull()
    expect(describeWeekQuestions(records.map(({ date, completedWordCount }) => ({ date, completedWordCount })), today, 10)).toBeNull()
  })
})
