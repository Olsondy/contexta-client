import type { LearningRemoteRequest, LearningRemoteTransport } from '@/data/learning'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '@/api/request'
import { createLearningDataFacade, createRemoteLearningRepository } from '@/data/learning'

describe('remote audio playback', () => {
  it('requests a fresh authorized playback URL for the frozen asset', async () => {
    const calls: LearningRemoteRequest[] = []
    const transport: LearningRemoteTransport = { request: async <T>(request: LearningRemoteRequest) => {
      calls.push(request)
      return { audioAssetId: 'asset', playbackUrl: 'https://media.example.test/audio', expiresAt: new Date(Date.now() + 60000).toISOString() } as T
    } }
    const learning = createLearningDataFacade({ repository: createRemoteLearningRepository(transport) })
    const playback = await learning.issueAudioPlayback('asset')
    expect(playback.url).toBe('https://media.example.test/audio')
    expect(calls).toEqual([{ method: 'GET', path: '/api/v1/audio-assets/asset/playback' }])
  })

  it('rejects the response if the account changes while the URL is being issued', async () => {
    let resolve: (value: unknown) => void = () => {}
    const transport: LearningRemoteTransport = { request: <T>() => new Promise<T>(done => resolve = value => done(value as T)) }
    const learning = createLearningDataFacade({ repository: createRemoteLearningRepository(transport) })
    const request = learning.issueAudioPlayback('asset')
    learning.clear()
    resolve({ audioAssetId: 'asset', playbackUrl: 'https://media.example.test/audio', expiresAt: new Date(Date.now() + 60000).toISOString() })
    await expect(request).rejects.toThrow('Account changed')
  })

  it('propagates a revoked release instead of treating it as missing audio', async () => {
    const request = vi.fn().mockRejectedValue(new HttpRequestError({ kind: 'server', statusCode: 410, code: 'RELEASE_REVOKED', message: 'revoked' }))
    const learning = createLearningDataFacade({ repository: createRemoteLearningRepository({ request }) })
    await expect(learning.issueAudioPlayback('asset')).rejects.toMatchObject({ code: 'RELEASE_REVOKED' })
    expect(learning.getSnapshot().session).toBeNull()
  })
})
