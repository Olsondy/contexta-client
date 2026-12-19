import type { PracticeHeartbeat } from '@/domain/goal-plan'
import { describe, expect, it, vi } from 'vitest'
import { createPracticeTimeReporter } from '@/services/practice-time-reporter'

describe('practice heartbeat lifecycle', () => {
  it('serializes start, heartbeat, pause and a new start after background', async () => {
    const calls: PracticeHeartbeat[] = []
    const send = vi.fn(async (body: PracticeHeartbeat, _key: string) => {
      calls.push(body)
      return { clockId: 'clock', sequence: body.action === 'start' ? 0 : body.sequence, status: body.action === 'pause' ? 'paused' as const : 'active' as const }
    })
    const reporter = createPracticeTimeReporter(send)
    reporter.resume('session')
    reporter.resume('session')
    await reporter.tick()
    await reporter.pause()
    reporter.resume('session')
    await reporter.tick()
    expect(calls).toEqual([
      { action: 'start', sessionId: 'session' },
      { action: 'heartbeat', sessionId: 'session', clockId: 'clock', sequence: 1 },
      { action: 'pause', sessionId: 'session', clockId: 'clock', sequence: 2 },
      { action: 'start', sessionId: 'session' },
      { action: 'heartbeat', sessionId: 'session', clockId: 'clock', sequence: 1 },
    ])
    expect(new Set(send.mock.calls.map(call => call[1])).size).toBe(5)
  })

  it('starts a fresh clock after a failed heartbeat and does not replay the old action', async () => {
    const send = vi.fn(async (body: PracticeHeartbeat, _key: string) => {
      if (body.action === 'heartbeat')
        throw new Error('offline')
      return { clockId: 'clock', sequence: 0, status: 'active' as const }
    })
    const reporter = createPracticeTimeReporter(send)
    reporter.resume('s')
    await expect(reporter.tick()).rejects.toThrow('offline')
    await reporter.tick()
    expect(send.mock.calls.map(call => call[0].action)).toEqual(['start', 'heartbeat', 'start'])
  })

  it('pauses after a delayed start before resuming and discards late account responses on disposal', async () => {
    let release!: (value: { clockId: string, sequence: number, status: 'active' }) => void
    const gate = new Promise<{ clockId: string, sequence: number, status: 'active' }>(resolve => release = resolve)
    const send = vi.fn().mockReturnValueOnce(gate).mockResolvedValue({ clockId: 'clock', sequence: 1, status: 'paused' })
    const reporter = createPracticeTimeReporter(send)
    reporter.resume('s')
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    const pause = reporter.pause()
    release({ clockId: 'clock', sequence: 0, status: 'active' })
    await pause
    expect(send.mock.calls.map(call => call[0].action)).toEqual(['start', 'pause'])
    reporter.dispose()
    reporter.resume('other')
    await reporter.tick()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('preserves a pause boundary when the page resumes while a heartbeat is in flight', async () => {
    let release!: (value: { clockId: string, sequence: number, status: 'active' }) => void
    const gate = new Promise<{ clockId: string, sequence: number, status: 'active' }>(resolve => release = resolve)
    const send = vi.fn().mockResolvedValueOnce({ clockId: 'old', sequence: 0, status: 'active' }).mockReturnValueOnce(gate).mockResolvedValueOnce({ clockId: 'old', sequence: 2, status: 'paused' }).mockResolvedValueOnce({ clockId: 'new', sequence: 0, status: 'active' })
    const reporter = createPracticeTimeReporter(send)
    reporter.resume('s')
    const tick = reporter.tick()
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    const pause = reporter.pause()
    reporter.resume('s')
    release({ clockId: 'old', sequence: 1, status: 'active' })
    await Promise.all([tick, pause])
    expect(send.mock.calls.map(call => call[0].action)).toEqual(['start', 'heartbeat', 'pause', 'start'])
  })
})
