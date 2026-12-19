import { describe, expect, it } from 'vitest'
import { createAcquisitionSourceProvider, readAcquisitionSource } from '../src/services/acquisition-source'

describe('acquisition source', () => {
  it('reads the launch scene and the channel query', () => {
    expect(readAcquisitionSource({ scene: 1047, query: { ch: 'xhs-launch' } })).toEqual({ scene: 1047, channel: 'xhs-launch' })
    expect(readAcquisitionSource({ scene: 1007, query: {} })).toEqual({ scene: 1007 })
    expect(readAcquisitionSource({ query: { ch: ' XHS ' } })).toEqual({ channel: 'xhs' })
  })

  it('reads the share token a challenge link opens with', () => {
    expect(readAcquisitionSource({ scene: 1007, query: { token: 'q8Zt3vN0bW1yR4cK7mXp2A' } })).toEqual({ scene: 1007, shareToken: 'q8Zt3vN0bW1yR4cK7mXp2A' })
    expect(readAcquisitionSource({ query: { token: 'not a token' } })).toBeUndefined()
  })

  it('drops values the server would reject instead of blocking sign-in', () => {
    expect(readAcquisitionSource({ scene: 0, query: { ch: 'a'.repeat(33) } })).toBeUndefined()
    expect(readAcquisitionSource({ scene: '1047', query: { ch: 'bad_channel' } })).toBeUndefined()
    expect(readAcquisitionSource({ scene: 1001.5, query: null })).toBeUndefined()
    expect(readAcquisitionSource(undefined)).toBeUndefined()
  })

  it('returns nothing when the host cannot report launch options', () => {
    const provider = createAcquisitionSourceProvider(() => {
      throw new Error('unsupported')
    })
    expect(provider.get()).toBeUndefined()
  })
})
