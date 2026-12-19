import { describe, expect, it } from 'vitest'
import {
  canSaveDailyGoalDraft,
  DAILY_GOAL_PRESETS,
  dailyGoalRatio,
  describeDailyGoalCard,
  describeGoalInfo,
  describeGoalMoment,
  GOAL_MOMENT_STAY_MS,
  goalInfoRemainingAt,
  parseDailyGoalInput,
  previewDailyGoalDraft,
  shouldCelebrateDailyGoal,
  standardEase,
} from '../src/domain/daily-goal'

describe('goal moment line', () => {
  it('names the count against the goal and invites the learner to carry on', () => {
    expect(describeGoalMoment({ goalQuestionCount: 10, handledQuestionCount: 10, goalReached: true }))
      .toEqual({ line: '今天的目标，达成啦。', detail: '10 / 10 题 · 按你的节奏继续' })
  })

  it('has nothing to say without a goal', () => {
    expect(describeGoalMoment({ goalQuestionCount: null, handledQuestionCount: 10, goalReached: false })).toBeNull()
  })

  it('stays about 6.4 seconds', () => {
    expect(GOAL_MOMENT_STAY_MS).toBe(6400)
  })
})

describe('daily goal celebration', () => {
  const reward = { goalReachedByEvent: true, replayed: false }

  it('celebrates only the accepted event that crossed the threshold', () => {
    expect(shouldCelebrateDailyGoal(reward)).toBe(true)
  })

  it.each([
    ['no confirmed reward (skip, failure, conflict recovery)', null],
    ['an event that did not cross the threshold', { goalReachedByEvent: false, replayed: false }],
    ['an idempotent replay', { goalReachedByEvent: true, replayed: true }],
  ])('stays quiet for %s', (_, value) => {
    expect(shouldCelebrateDailyGoal(value)).toBe(false)
  })
})

describe('daily goal ring', () => {
  it('fills by today\'s count, empty without a goal and capped once passed', () => {
    expect(dailyGoalRatio(3, null)).toBe(0)
    expect(dailyGoalRatio(3, 10)).toBe(0.3)
    expect(dailyGoalRatio(14, 10)).toBe(1)
  })
})

describe('daily goal drawer', () => {
  it('offers the common presets', () => {
    expect(DAILY_GOAL_PRESETS).toEqual([5, 10, 15, 20])
  })

  it.each([
    ['1', { value: 1 }],
    [' 100 ', { value: 100 }],
    ['', { empty: true }],
    ['0', { error: '请输入 1 到 100 之间的题数' }],
    ['101', { error: '请输入 1 到 100 之间的题数' }],
    ['7.5', { error: '请输入 1 到 100 之间的题数' }],
    ['abc', { error: '请输入 1 到 100 之间的题数' }],
  ])('reads a custom goal of %j', (text, expected) => {
    expect(parseDailyGoalInput(text)).toEqual(expected)
  })

  it('previews the ring as the choice changes', () => {
    expect(previewDailyGoalDraft(6, null)).toEqual({ state: 'no-goal', ratio: 0, status: '选一个每天的题数' })
    expect(previewDailyGoalDraft(6, 10)).toEqual({ state: 'open', ratio: 0.6, status: '还差 4 题' })
  })

  it('shows a lowered goal that today already passes as reached, without anything to replay', () => {
    expect(previewDailyGoalDraft(6, 5)).toEqual({ state: 'reached', ratio: 1, status: '今日目标已达成' })
  })

  it('saves only a new goal', () => {
    expect(canSaveDailyGoalDraft(null, null)).toBe(false)
    expect(canSaveDailyGoalDraft(10, 10)).toBe(false)
    expect(canSaveDailyGoalDraft(15, 10)).toBe(true)
    expect(canSaveDailyGoalDraft(5, null)).toBe(true)
  })
})

describe('answer page goal ring', () => {
  it('invites setting a goal and still counts today when none is set', () => {
    expect(describeDailyGoalCard({ goalQuestionCount: null, handledQuestionCount: 4, goalReached: false })).toEqual({
      state: 'no-goal',
      ratio: 0,
      title: '设置每日目标',
      detail: '今日已练 4 题',
      label: '未设置每日目标，今日已练 4 题',
    })
  })

  it('shows what is left toward an open goal', () => {
    expect(describeDailyGoalCard({ goalQuestionCount: 10, handledQuestionCount: 4, goalReached: false })).toMatchObject({
      state: 'open',
      ratio: 0.4,
      title: '今日目标',
      detail: '已练 4 / 10 题 · 还差 6 题',
    })
  })

  it('says the goal is reached in words, following the Server rather than the counts', () => {
    expect(describeDailyGoalCard({ goalQuestionCount: 10, handledQuestionCount: 12, goalReached: true })).toMatchObject({
      state: 'reached',
      ratio: 1,
      title: '今日目标已达成',
      detail: '已练 12 / 10 题',
    })
  })
})

describe('read-only goal dialog', () => {
  it('describes an open goal with what is left', () => {
    expect(describeGoalInfo({ goalQuestionCount: 10, handledQuestionCount: 4, goalReached: false })).toMatchObject({
      done: false,
      statusText: '进行中 · 未完成',
      remaining: 6,
      ratio: 0.4,
    })
  })

  it('shows nothing left once the goal is reached or passed', () => {
    expect(describeGoalInfo({ goalQuestionCount: 10, handledQuestionCount: 10, goalReached: true })).toMatchObject({ done: true, remaining: 0, ratio: 1 })
    expect(describeGoalInfo({ goalQuestionCount: 10, handledQuestionCount: 12, goalReached: true })).toMatchObject({
      done: true,
      statusText: '已完成',
      handled: 12,
      remaining: 0,
      ratio: 1,
    })
  })

  it('has nothing to show without a goal', () => {
    expect(describeGoalInfo({ goalQuestionCount: null, handledQuestionCount: 4, goalReached: false })).toBeNull()
  })

  it('runs the remaining count down from the goal as the ring draws', () => {
    const info = { goal: 10, remaining: 6 }

    expect(goalInfoRemainingAt(info, 0)).toBe(10)
    expect(goalInfoRemainingAt(info, 0.5)).toBe(8)
    expect(goalInfoRemainingAt(info, 1)).toBe(6)
    expect(goalInfoRemainingAt(info, 2)).toBe(6)
  })

  it('eases along the standard curve', () => {
    expect(standardEase(0)).toBe(0)
    expect(standardEase(1)).toBe(1)
    expect(standardEase(0.5)).toBeGreaterThan(0.85)
    expect(standardEase(0.25)).toBeLessThan(standardEase(0.5))
  })
})
