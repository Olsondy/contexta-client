import type { PracticeClock, PracticeHeartbeat } from '@/domain/goal-plan'

/** Serializes one foreground clock; uncertain or obsolete actions are never replayed as fresh presence. */
export function createPracticeTimeReporter(send: (body: PracticeHeartbeat, key: string) => Promise<PracticeClock>, onError: (error: unknown) => void = () => {}) {
  let desired: string | null = null
  let clock: PracticeClock | null = null
  let clockSession: string | null = null
  let retired = false
  let pending: Promise<void> = Promise.resolve()
  let tickPending = false
  let serial = 0
  const key = () => `ctxa-presence-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${++serial}`
  function enqueue(action: () => Promise<void>) {
    const result = pending.catch(() => {}).then(action)
    pending = result
    return result
  }
  async function request(body: PracticeHeartbeat) {
    return send(body, key())
  }
  async function reconcile() {
    if (retired)
      return
    if (clock && (desired !== clockSession || clock.status !== 'active')) {
      const previous = clock
      const sessionId = clockSession!
      clock = null
      clockSession = null
      if (previous.status === 'active')
        await request({ action: 'pause', sessionId, clockId: previous.clockId, sequence: previous.sequence + 1 })
    }
    if (!retired && desired && !clock) {
      const sessionId = desired
      const result = await request({ action: 'start', sessionId })
      if (!retired) {
        clock = result
        clockSession = sessionId
        if (desired !== sessionId)
          await reconcile()
      }
    }
  }
  function run(action: () => Promise<void>) {
    return enqueue(async () => {
      try {
        await action()
      }
      catch (error) {
        clock = null
        clockSession = null
        throw error
      }
    })
  }
  return {
    resume(sessionId: string) {
      if (retired || desired === sessionId)
        return
      desired = sessionId
      void run(reconcile).catch(onError)
    },
    pause() {
      desired = null
      return run(async () => {
        const previous = clock
        const sessionId = clockSession
        clock = null
        clockSession = null
        if (!retired && previous?.status === 'active' && sessionId)
          await request({ action: 'pause', sessionId, clockId: previous.clockId, sequence: previous.sequence + 1 })
        await reconcile()
      })
    },
    tick() {
      if (tickPending)
        return Promise.resolve()
      tickPending = true
      return run(async () => {
        const hadClock = Boolean(clock)
        await reconcile()
        if (!hadClock)
          return
        if (!retired && desired && clock && clockSession === desired && clock.status === 'active') {
          const result = await request({ action: 'heartbeat', sessionId: desired, clockId: clock.clockId, sequence: clock.sequence + 1 })
          if (!retired) {
            clock = result
            if (desired !== clockSession)
              await reconcile()
          }
        }
      }).finally(() => tickPending = false)
    },
    dispose() {
      retired = true
      desired = null
      clock = null
      clockSession = null
    },
  }
}
