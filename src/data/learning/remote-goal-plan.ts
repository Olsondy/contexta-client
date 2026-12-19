import type { GoalPlanPort } from './goal-plan-port'
import type { SyncKeyValueStorage } from './persistence'
import type { LearningRemoteTransport } from './remote-repository'
import type { ServerOperationBody, ServerOperationResponse } from '@/api/generated/server-api'
import type { GoalPlan, PracticeHeartbeat } from '@/domain/goal-plan'

export const GOAL_API_PATHS = {
  plan: '/api/v1/me/goal-plan',
  answers: '/api/v1/me/goal-plan/answers',
  heartbeat: '/api/v1/me/practice-heartbeats',
} as const

type GoalDto = ServerOperationResponse<'getMyGoalPlan'>['goalPlan']
export function mapRemoteGoalPlan(dto: GoalDto, achievedByRequest = false): GoalPlan {
  return {
    mode: dto.mode,
    onboarding: dto.onboarding,
    targets: dto.mode === 'threePart' && dto.targets ? { ...dto.targets } : null,
    enabled: dto.enabled,
    date: dto.date,
    timezone: dto.timezone,
    progress: { ...dto.progress },
    satisfied: dto.satisfied,
    achievement: dto.achievement ? { ...dto.achievement } : null,
    achievedByRequest,
  }
}

/** Durable interval retries belong to one authenticated account, never to the shared cache. */
export function createRemoteGoalPlan(
  transport: LearningRemoteTransport,
  createId: () => string,
  persistence?: { accountId: string, storage: SyncKeyValueStorage },
): GoalPlanPort {
  // Retire only this account's old, unaccepted intervals; never convert them into time.
  if (persistence) {
    try {
      persistence.storage.setStorageSync(`ctxa.practice-intervals.v1.${persistence.accountId}`, [])
    }
    catch { /* Retry cleanup on the next repository creation. */ }
  }
  const pendingCommands = new Map<string, string>()
  async function heartbeat(body: PracticeHeartbeat, key: string) {
    const response = await transport.request<ServerOperationResponse<'reportMyPracticeHeartbeat'>>({
      method: 'POST',
      path: GOAL_API_PATHS.heartbeat,
      body,
      headers: { 'Idempotency-Key': key },
    })
    return { clock: response.clock, plan: mapRemoteGoalPlan(response.goalPlan, !response.replayed && response.achievedByRequest) }
  }
  async function command(path: string, method: 'POST' | 'PUT', body: ServerOperationBody<'submitMyGoalAnswers'> | ServerOperationBody<'updateMyGoalPlan'>) {
    const identity = `${path}:${JSON.stringify(body)}`
    const key = pendingCommands.get(identity) ?? `ctxa-goal-${createId()}`
    pendingCommands.set(identity, key)
    const response = await transport.request<ServerOperationResponse<'updateMyGoalPlan'>>({ method, path, body, headers: { 'Idempotency-Key': key } })
    pendingCommands.clear()
    return mapRemoteGoalPlan(response.goalPlan, !response.replayed && response.achievedByRequest)
  }
  return {
    async read() {
      const response = await transport.request<ServerOperationResponse<'getMyGoalPlan'>>({ method: 'GET', path: GOAL_API_PATHS.plan })
      return mapRemoteGoalPlan(response.goalPlan)
    },
    submitAnswers: answers => command(GOAL_API_PATHS.answers, 'POST', { ...answers, intent: 'initial' }),
    update: (targets, enabled) => command(GOAL_API_PATHS.plan, 'PUT', { targets: { ...targets }, enabled }),
    heartbeat,
  }
}
