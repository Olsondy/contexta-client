/** Client-owned model; deliberately not a provisional HTTP DTO. */
export type GoalAnswer = 'A' | 'B' | 'C' | 'D'
export interface GoalAnswers { schedule: GoalAnswer, intensity: GoalAnswer }
export interface GoalTargets { questions: number, minutes: number, words: number }
export interface GoalPlan {
  mode?: 'legacy' | 'threePart'
  satisfied?: boolean
  achievedByRequest?: boolean
  onboarding: 'required' | 'exempt' | 'completed'
  targets: GoalTargets | null
  enabled: boolean
  date: string
  timezone: string
  progress: { questions: number, seconds: number, words: number }
  achievement: { at: string, reason: 'practice' | 'adjustment' | 'reenabled' } | null
}
export interface PracticeInterval { sessionId: string, startedAt: number, endedAt: number }
export type PracticeHeartbeat = { action: 'start', sessionId: string } | { action: 'heartbeat' | 'pause', sessionId: string, clockId: string, sequence: number }
export interface PracticeClock { clockId: string, sequence: number, status: 'active' | 'paused' }

export const GOAL_QUESTIONS = [
  { key: 'schedule', title: '你通常怎么安排英语练习？', options: [
    { value: 'A', text: '忙里抽空，分几次练' },
    { value: 'B', text: '每天留一小段固定时间' },
    { value: 'C', text: '每天安排一段专门的学习时间' },
    { value: 'D', text: '时间比较充裕，可以分多轮练' },
  ] },
  { key: 'intensity', title: '你希望每天的练习量是？', options: [
    { value: 'A', text: '少一点，先养成习惯' },
    { value: 'B', text: '适量练习，稳定积累' },
    { value: 'C', text: '多练一些，认真巩固' },
    { value: 'D', text: '投入更多，集中提升' },
  ] },
] as const

export function isGoalAnswer(value: unknown): value is GoalAnswer {
  return value === 'A' || value === 'B' || value === 'C' || value === 'D'
}
export function isGoalAnswers(value: Partial<GoalAnswers>): value is GoalAnswers {
  return isGoalAnswer(value.schedule) && isGoalAnswer(value.intensity)
}
export const GOAL_TARGET_LIMITS: GoalTargets = { questions: 100, minutes: 1440, words: 1000 }

export function validGoalTargets(targets: GoalTargets): boolean {
  // API 8.1.0 input bounds; recommendations remain server configured.
  return !!targets && ['questions', 'minutes', 'words'].every((key) => {
    const value = targets[key as keyof GoalTargets]
    return Number.isSafeInteger(value) && value > 0 && value <= GOAL_TARGET_LIMITS[key as keyof GoalTargets]
  })
}
export function cloneGoalPlan(plan: GoalPlan): GoalPlan {
  return { ...plan, targets: plan.targets ? { ...plan.targets } : null, progress: { ...plan.progress }, achievement: plan.achievement ? { ...plan.achievement } : null }
}
export function goalPlanRows(plan: GoalPlan) {
  const rows = [
    { key: 'questions' as const, label: '答题数', value: plan.progress.questions, target: plan.targets?.questions ?? 0, unit: '题' },
    { key: 'minutes' as const, label: '练习时间', value: Math.floor(plan.progress.seconds / 60), target: plan.targets?.minutes ?? 0, unit: '分钟' },
    { key: 'words' as const, label: '完成词数', value: plan.progress.words, target: plan.targets?.words ?? 0, unit: '词' },
  ]
  return rows.map(row => ({ ...row, reached: plan.enabled && row.target > 0 && row.value >= row.target, ratio: plan.enabled && row.target > 0 ? Math.min(1, row.value / row.target) : 0 }))
}
export function goalPlanStatus(plan: GoalPlan): string {
  if (!plan.targets)
    return '了解你的节奏，设置每日目标'
  if (!plan.enabled)
    return '目标已关闭，练习仍会记录'
  const count = goalPlanRows(plan).filter(row => row.reached).length
  if (plan.achievement)
    return (plan.satisfied ?? count === 3) ? '今天的目标，达成啦' : '今日已达成 · 当前目标已调整'
  return `已完成 ${count} / 3 项`
}
