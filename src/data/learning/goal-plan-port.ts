import type { GoalAnswers, GoalPlan, GoalTargets, PracticeClock, PracticeHeartbeat, PracticeInterval } from '@/domain/goal-plan'

/** Optional repository capability; the authenticated remote adapter uses API 8.1.0. */
export interface GoalPlanPort {
  read: () => Promise<GoalPlan>
  submitAnswers: (answers: GoalAnswers) => Promise<GoalPlan>
  update: (targets: GoalTargets, enabled: boolean) => Promise<GoalPlan>
  reportTime?: (interval: PracticeInterval) => Promise<GoalPlan>
  heartbeat: (body: PracticeHeartbeat, key: string) => Promise<{ clock: PracticeClock, plan: GoalPlan }>
}
