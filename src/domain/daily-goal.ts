interface DailyProgress {
  goalQuestionCount: number | null
  handledQuestionCount: number
  goalReached: boolean
}

/**
 * The goal moment plays once, for the accepted event that first crossed the goal. Replays, skips,
 * failures, conflict recovery and later goal changes never replay it.
 */
export function shouldCelebrateDailyGoal(reward: { goalReachedByEvent: boolean, replayed: boolean } | null): boolean {
  return reward !== null && reward.goalReachedByEvent && !reward.replayed
}

export const DAILY_GOAL_PRESETS = [5, 10, 15, 20] as const
export const DAILY_GOAL_MIN = 1
export const DAILY_GOAL_MAX = 100

/** How much of the ring is filled: 0 without a goal, capped at 1 once the goal is passed. */
export function dailyGoalRatio(handled: number, goal: number | null): number {
  if (goal === null || goal <= 0)
    return 0
  return Math.min(1, Math.max(0, handled / goal))
}

export type DailyGoalInput = { value: number } | { error: string } | { empty: true }

/** A custom goal is a whole number of questions from 1 to 100; anything else keeps the draft unchanged. */
export function parseDailyGoalInput(text: string): DailyGoalInput {
  const value = text.trim()
  if (value === '')
    return { empty: true }
  if (!/^\d+$/.test(value) || Number(value) < DAILY_GOAL_MIN || Number(value) > DAILY_GOAL_MAX)
    return { error: `请输入 ${DAILY_GOAL_MIN} 到 ${DAILY_GOAL_MAX} 之间的题数` }
  return { value: Number(value) }
}

export interface DailyGoalDraftPreview {
  state: 'no-goal' | 'open' | 'reached'
  ratio: number
  /** Status line under the drawer ring. */
  status: string
}

/**
 * Live preview in the goal drawer while a goal is being chosen. It only describes the choice: a
 * lower goal that today's count already passes reads as reached, and never replays a celebration.
 */
export function previewDailyGoalDraft(handled: number, goal: number | null): DailyGoalDraftPreview {
  if (goal === null)
    return { state: 'no-goal', ratio: 0, status: '选一个每天的题数' }
  if (handled >= goal)
    return { state: 'reached', ratio: 1, status: '今日目标已达成' }
  return { state: 'open', ratio: dailyGoalRatio(handled, goal), status: `还差 ${goal - handled} 题` }
}

/** The draft can be saved only when it is a goal and differs from the saved one. */
export function canSaveDailyGoalDraft(draft: number | null, saved: number | null): boolean {
  return draft !== null && draft !== saved
}

export interface DailyGoalCardDescription {
  state: 'no-goal' | 'open' | 'reached'
  ratio: number
  title: string
  detail: string
  /** Full sentence for assistive technology, including what a tap does. */
  label: string
}

/** The answer page's goal ring, from the Server's daily progress; a tap only shows today's goal. */
export function describeDailyGoalCard(daily: DailyProgress): DailyGoalCardDescription {
  const handled = daily.handledQuestionCount
  const goal = daily.goalQuestionCount
  if (goal === null) {
    return {
      state: 'no-goal',
      ratio: 0,
      title: '设置每日目标',
      detail: `今日已练 ${handled} 题`,
      label: `未设置每日目标，今日已练 ${handled} 题`,
    }
  }
  if (daily.goalReached) {
    return {
      state: 'reached',
      ratio: 1,
      title: '今日目标已达成',
      detail: `已练 ${handled} / ${goal} 题`,
      label: `今日目标已达成，已练 ${handled} / ${goal} 题。查看今日目标`,
    }
  }
  const left = Math.max(0, goal - handled)
  return {
    state: 'open',
    ratio: dailyGoalRatio(handled, goal),
    title: '今日目标',
    detail: `已练 ${handled} / ${goal} 题 · 还差 ${left} 题`,
    label: `今日目标，已练 ${handled} / ${goal} 题，还差 ${left} 题。查看今日目标`,
  }
}

export interface GoalInfoDescription {
  done: boolean
  /** Text beside the status dot; the dot's colour never carries the state alone. */
  statusText: string
  goal: number
  handled: number
  /** Questions left today; 0 once the goal is reached. */
  remaining: number
  /** 0–1 share of the goal, capped at 1. */
  ratio: number
  /** Full sentence for assistive technology. */
  label: string
}

/** The read-only goal dialog on the answer page; null without a goal, where no ring is shown. */
export function describeGoalInfo(daily: DailyProgress): GoalInfoDescription | null {
  const goal = daily.goalQuestionCount
  if (goal === null || goal <= 0)
    return null
  const handled = Math.max(0, daily.handledQuestionCount)
  const done = daily.goalReached
  const remaining = done ? 0 : Math.max(0, goal - handled)
  const statusText = done ? '已完成' : '进行中 · 未完成'
  return {
    done,
    statusText,
    goal,
    handled,
    remaining,
    ratio: done ? 1 : dailyGoalRatio(handled, goal),
    label: `今日目标，${done ? '已完成' : '未完成'}，每天 ${goal} 题，今日已练 ${handled} 题，剩余 ${remaining} 题`,
  }
}

/**
 * The remaining count while the ring draws: it runs down from the goal as `progress` goes 0 → 1, so
 * the number and the ring always agree.
 */
export function goalInfoRemainingAt(info: Pick<GoalInfoDescription, 'goal' | 'remaining'>, progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress))
  return Math.round(info.goal - (info.goal - info.remaining) * clamped)
}

/** `cubic-bezier(0.2, 0.8, 0.2, 1)` (`--ctxa-ease`) evaluated at time `t`, both 0–1. */
export function standardEase(t: number): number {
  if (t <= 0)
    return 0
  if (t >= 1)
    return 1
  let low = 0
  let high = 1
  let u = t
  for (let step = 0; step < 24; step++) {
    u = (low + high) / 2
    const x = 3 * (1 - u) * (1 - u) * u * 0.2 + 3 * (1 - u) * u * u * 0.2 + u * u * u
    if (x < t)
      low = u
    else
      high = u
  }
  return 3 * (1 - u) * (1 - u) * u * 0.8 + 3 * (1 - u) * u * u + u * u * u
}

/** How long the answer page's goal moment stays, from the buddy's entrance to its retreat. */
export const GOAL_MOMENT_STAY_MS = 6400

export interface GoalMomentLine {
  line: string
  detail: string
}

/** What the buddy says when today's goal is crossed; null without a goal. */
export function describeGoalMoment(daily: DailyProgress): GoalMomentLine | null {
  if (daily.goalQuestionCount === null)
    return null
  return {
    line: '今天的目标，达成啦。',
    detail: `${daily.handledQuestionCount} / ${daily.goalQuestionCount} 题 · 按你的节奏继续`,
  }
}
