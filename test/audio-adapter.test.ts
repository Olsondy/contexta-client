import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAudioPlayer } from '@/adapters/audio'

afterEach(() => vi.unstubAllGlobals())

describe('wechat audio adapter', () => {
  it('configures the mute switch before creating a player', async () => {
    const player = {}
    const create = vi.fn(() => player)
    let finish: (() => void) | undefined
    const configure = vi.fn((options: { obeyMuteSwitch: boolean, success: () => void }) => {
      expect(options.obeyMuteSwitch).toBe(false)
      finish = options.success
    })
    vi.stubGlobal('wx', { setInnerAudioOption: configure })
    vi.stubGlobal('uni', { createInnerAudioContext: create })

    const pending = createAudioPlayer()
    expect(create).not.toHaveBeenCalled()
    finish?.()
    expect(await pending).toBe(player)
    expect(create).toHaveBeenCalledOnce()
  })

  it('reports configuration failure without creating a player', async () => {
    const create = vi.fn()
    vi.stubGlobal('wx', { setInnerAudioOption: (options: { fail: (error: Error) => void }) => options.fail(new Error('unavailable')) })
    vi.stubGlobal('uni', { createInnerAudioContext: create })

    await expect(createAudioPlayer()).rejects.toThrow('unavailable')
    expect(create).not.toHaveBeenCalled()
  })
})
