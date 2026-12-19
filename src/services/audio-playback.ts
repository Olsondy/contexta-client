export interface AudioPlaybackPlayer {
  src: string
  play: () => void
  stop: () => void
  destroy: () => void
  onEnded: (callback: () => void) => void
  onError: (callback: () => void) => void
  onPlay: (callback: () => void) => void
  onWaiting: (callback: () => void) => void
}

export interface AudioPlaybackState {
  id: string | null
  status: 'idle' | 'loading' | 'playing'
}

export function createAudioPlayback(dependencies: {
  issue: (id: string) => Promise<{ url: string, expiresAt: number }>
  createPlayer: () => AudioPlaybackPlayer | Promise<AudioPlaybackPlayer>
  onError: (error: unknown) => void
  onStateChange?: (state: AudioPlaybackState) => void
}) {
  let revision = 0
  let player: AudioPlaybackPlayer | undefined
  let activeId: string | null = null

  function setState(id: string | null, status: AudioPlaybackState['status']) {
    activeId = id
    dependencies.onStateChange?.({ id, status })
  }

  function stop() {
    revision++
    setState(null, 'idle')
    const previous = player
    player = undefined
    if (previous) {
      try {
        previous.stop()
      }
      finally {
        previous.destroy()
      }
    }
  }

  async function play(id: string) {
    if (activeId === id) {
      stop()
      return
    }
    stop()
    setState(id, 'loading')
    const requestRevision = revision
    try {
      const source = await dependencies.issue(id)
      if (requestRevision !== revision)
        return
      if (source.expiresAt <= Date.now())
        throw new Error('Audio playback expired.')
      const current = await dependencies.createPlayer()
      if (requestRevision !== revision) {
        current.destroy()
        return
      }
      player = current
      current.onPlay(() => {
        if (player === current)
          setState(id, 'playing')
      })
      current.onWaiting(() => {
        if (player === current)
          setState(id, 'loading')
      })
      current.onEnded(() => {
        if (player === current)
          stop()
      })
      current.onError(() => {
        if (player === current) {
          stop()
          dependencies.onError(new Error('Audio playback failed.'))
        }
      })
      current.src = source.url
      current.play()
    }
    catch (error) {
      if (requestRevision === revision) {
        stop()
        dependencies.onError(error)
      }
    }
  }

  return { play, stop }
}
