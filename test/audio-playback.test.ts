import { describe, expect, it, vi } from 'vitest'
import { createAudioPlayback } from '@/services/audio-playback'

function setup(issue: (id: string) => Promise<{ url: string, expiresAt: number }> = vi.fn(async () => ({ url: 'https://media.example.test/audio', expiresAt: Date.now() + 60000 }))) {
  let ended: () => void = () => {}
  let failed: () => void = () => {}
  let played: () => void = () => {}
  let waiting: () => void = () => {}
  const player = {
    src: '',
    play: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
    onEnded: (callback: () => void) => { ended = callback },
    onError: (callback: () => void) => { failed = callback },
    onPlay: (callback: () => void) => { played = callback },
    onWaiting: (callback: () => void) => { waiting = callback },
  }
  const onError = vi.fn()
  const onStateChange = vi.fn()
  const createPlayer = vi.fn(() => player)
  const audio = createAudioPlayback({ issue, createPlayer, onError, onStateChange })
  return { audio, player, createPlayer, onError, onStateChange, ended: () => ended(), failed: () => failed(), played: () => played(), waiting: () => waiting() }
}

describe('audio playback', () => {
  it('plays the issued audio and releases the player on completion', async () => {
    const { audio, player, ended } = setup()
    await audio.play('asset')
    expect(player.src).toBe('https://media.example.test/audio')
    expect(player.play).toHaveBeenCalledOnce()
    ended()
    expect(player.destroy).toHaveBeenCalledOnce()
  })

  it('does not play a request that resolves after leaving the page', async () => {
    let resolve: (value: { url: string, expiresAt: number }) => void = () => {}
    const issue = vi.fn(() => new Promise<{ url: string, expiresAt: number }>(done => resolve = done))
    const { audio, createPlayer } = setup(issue)
    const pending = audio.play('asset')
    audio.stop()
    resolve({ url: 'https://media.example.test/audio', expiresAt: Date.now() + 60000 })
    await pending
    expect(createPlayer).not.toHaveBeenCalled()
  })

  it('reports playback failures and permits another attempt', async () => {
    const { audio, failed, player, onError } = setup()
    await audio.play('asset')
    failed()
    expect(onError).toHaveBeenCalledOnce()
    expect(player.destroy).toHaveBeenCalledOnce()
    await audio.play('asset')
    expect(player.play).toHaveBeenCalledTimes(2)
  })

  it('reports actual playback and buffering, and stops on a second tap', async () => {
    const { audio, player, onStateChange, played, waiting } = setup()
    await audio.play('asset')
    expect(onStateChange).toHaveBeenLastCalledWith({ id: 'asset', status: 'loading' })
    played()
    expect(onStateChange).toHaveBeenLastCalledWith({ id: 'asset', status: 'playing' })
    waiting()
    expect(onStateChange).toHaveBeenLastCalledWith({ id: 'asset', status: 'loading' })
    await audio.play('asset')
    expect(player.destroy).toHaveBeenCalledOnce()
    expect(onStateChange).toHaveBeenLastCalledWith({ id: null, status: 'idle' })
  })

  it('ignores an earlier audio request when another is selected', async () => {
    let resolveFirst: (value: { url: string, expiresAt: number }) => void = () => {}
    const issue = vi.fn((id: string) => id === 'first'
      ? new Promise<{ url: string, expiresAt: number }>(resolve => resolveFirst = resolve)
      : Promise.resolve({ url: 'https://media.example.test/second', expiresAt: Date.now() + 60000 }))
    const { audio, player, onStateChange } = setup(issue)
    const first = audio.play('first')
    await audio.play('second')
    resolveFirst({ url: 'https://media.example.test/first', expiresAt: Date.now() + 60000 })
    await first
    expect(player.src).toBe('https://media.example.test/second')
    expect(onStateChange).toHaveBeenLastCalledWith({ id: 'second', status: 'loading' })
  })

  it('destroys a player whose configuration completes after playback is stopped', async () => {
    const { player, onError } = setup()
    let resolvePlayer: (value: typeof player) => void = () => {}
    const audio = createAudioPlayback({
      issue: async () => ({ url: 'https://media.example.test/audio', expiresAt: Date.now() + 60000 }),
      createPlayer: () => new Promise(resolve => resolvePlayer = resolve),
      onError,
    })
    const pending = audio.play('asset')
    await Promise.resolve()
    audio.stop()
    resolvePlayer(player)
    await pending
    expect(player.destroy).toHaveBeenCalledOnce()
    expect(player.play).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
