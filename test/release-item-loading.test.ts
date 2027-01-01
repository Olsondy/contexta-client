import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { createLearningDataFacade, createRemoteLearningRepository, LEARNING_API_PATHS } from '../src/data/learning'

afterEach(() => vi.useRealTimers())

function body<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: Array<{ name: string, body: unknown }> }
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found.body as Response
}

function httpError(statusCode: number, code?: string) {
  return new HttpRequestError({ kind: 'server', message: 'failed', statusCode, code })
}

const PAGE_SIZE = 100

function setup(count: number) {
  const wordbooks = body<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
  const wordbook = wordbooks.items.find(item => item.accessTier === 'free')!
  const releaseItem = body<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
  const state = {
    releaseId: 'release-1',
    cards: [] as string[],
    lists: 0,
    active: 0,
    peak: 0,
    answer: (_id: string): Error | undefined => undefined,
  }
  const repository = createRemoteLearningRepository({
    request: async <Response>(request: LearningRemoteRequest) => {
      if (request.path === LEARNING_API_PATHS.personalWordbooks)
        return { ...wordbooks, items: [wordbook] } as Response
      if (request.path === LEARNING_API_PATHS.learningState) {
        return { currentWordbook: { wordbookId: wordbook.wordbookId }, lastLearnedAt: null, requestId: 'state', resumableSessions: [], wordbooks: [] } as Response
      }
      if (request.path === LEARNING_API_PATHS.bookmarks)
        return { items: [] } as Response
      if (request.path === LEARNING_API_PATHS.releaseItems(wordbook.wordbookId)) {
        state.lists += 1
        const start = Number(request.query?.cursor ?? 0)
        const end = Math.min(count, start + PAGE_SIZE)
        return {
          items: Array.from({ length: end - start }, (_, offset) => ({
            access: 'free',
            learningPriority: releaseItem.learningPriority,
            position: start + offset + 1,
            pronunciation: releaseItem.pronunciation,
            questionCount: releaseItem.questions.length,
            releaseItemId: `${state.releaseId}-${start + offset}`,
            senses: releaseItem.senses,
            word: `word-${start + offset}`,
            wordId: `id-${start + offset}`,
          })),
          nextCursor: end < count ? String(end) : null,
          releaseId: state.releaseId,
        } as Response
      }
      const id = decodeURIComponent(request.path.split('/').pop()!)
      state.cards.push(id)
      state.peak = Math.max(state.peak, ++state.active)
      await Promise.resolve()
      state.active -= 1
      const error = state.answer(id)
      if (error)
        throw error
      const index = id.split('-').pop()
      return { ...releaseItem, releaseId: id.replace(/-\d+$/, ''), releaseItemId: id, word: `word-${index}`, wordbookId: wordbook.wordbookId } as Response
    },
  })
  const { wordbookId } = wordbook
  return { repository, state, wordbookId, key: (index: number) => ({ wordbookId, word: `word-${index}` }) }
}

describe('word list loading', () => {
  it('lists a full-size wordbook without reading any card', async () => {
    const { repository, state, wordbookId } = setup(240)
    const tracks = await repository.listWordTracks(wordbookId)
    expect(state.lists).toBe(3)
    expect(state.cards).toEqual([])
    expect(tracks.map(track => track.word)).toEqual(Array.from({ length: 240 }, (_, index) => `word-${index}`))
    expect(tracks[0]).toMatchObject({ detail: 'pending', position: 1, wordId: 'id-0', relatedVocabulary: [] })
    expect(tracks[0].senses.length).toBeGreaterThan(0)
    expect(tracks[0].questionTotal).toBeGreaterThan(0)
  })

  it('reads a card once and keeps it when the list is refreshed', async () => {
    const { repository, state, wordbookId, key } = setup(8)
    await repository.listWordTracks(wordbookId)
    await Promise.all([repository.loadWordTrack!(key(3)), repository.loadWordTrack!(key(3))])
    await repository.loadWordTrack!(key(3))
    const tracks = await repository.listWordTracks(wordbookId)
    expect(state.cards).toEqual(['release-1-3'])
    expect(tracks[3]).toMatchObject({ word: 'word-3', position: 4 })
    expect(tracks[3].detail).toBeUndefined()
    expect(tracks[3].cardReading?.paragraphs.length).toBeGreaterThan(0)
    expect(tracks[4].detail).toBe('pending')
  })

  it('reads the cards of a new Release instead of reusing the old ones', async () => {
    const { repository, state, wordbookId, key } = setup(3)
    await repository.listWordTracks(wordbookId)
    await repository.loadWordTrack!(key(0))
    state.releaseId = 'release-2'
    const tracks = await repository.listWordTracks(wordbookId)
    expect(tracks.every(track => track.releaseId === 'release-2' && track.detail === 'pending')).toBe(true)
  })

  it('stays within the parallel request limit', async () => {
    const { repository, state, wordbookId, key } = setup(20)
    await repository.listWordTracks(wordbookId)
    await Promise.all(Array.from({ length: 20 }, (_, index) => repository.loadWordTrack!(key(index))))
    expect(state.cards).toHaveLength(20)
    expect(state.peak).toBe(6)
  })

  it.each([429, 503])('waits out a busy Server answering %s', async (status) => {
    vi.useFakeTimers()
    const { repository, state, wordbookId, key } = setup(4)
    await repository.listWordTracks(wordbookId)
    state.answer = () => state.cards.length < 3 ? httpError(status) : undefined
    const card = repository.loadWordTrack!(key(0))
    await vi.runAllTimersAsync()
    expect((await card).detail).toBeUndefined()
    expect(state.cards).toHaveLength(3)
  })

  it('does not repeat a read that failed for another reason', async () => {
    const { repository, state, wordbookId, key } = setup(4)
    await repository.listWordTracks(wordbookId)
    state.answer = () => httpError(500)
    await expect(repository.loadWordTrack!(key(0))).rejects.toMatchObject({ statusCode: 500 })
    expect(state.cards).toHaveLength(1)
  })
})

describe('cards on the learning pages', () => {
  async function loaded(count = 8) {
    const context = setup(count)
    const learning = createLearningDataFacade({ repository: context.repository })
    await learning.loadLearning()
    return { ...context, learning, track: (index: number) => learning.getWordTrack(context.key(index)) }
  }

  it('keeps one failed card to itself and completes it on retry', async () => {
    const { learning, state, key, track } = await loaded()
    state.answer = id => id.endsWith('-1') ? httpError(500) : undefined
    await learning.loadWordDetails([key(0), key(1)])
    expect(learning.getSnapshot()).toMatchObject({ ready: true })
    expect(learning.getSnapshot().wordTracks).toHaveLength(8)
    expect([track(0)?.detail, track(1)?.detail, track(2)?.detail]).toEqual([undefined, 'failed', 'pending'])
    state.answer = () => undefined
    await learning.loadWordDetails([key(1)])
    expect(track(1)?.detail).toBeUndefined()
  })

  it('moves to the new Release when the listed one was replaced', async () => {
    const { learning, state, key, track } = await loaded()
    state.releaseId = 'release-2'
    state.answer = id => id.startsWith('release-1') ? httpError(409, 'RELEASE_CHANGED') : undefined
    await learning.loadWordDetails([key(0), key(1)])
    await vi.waitFor(() => expect(track(0)).toMatchObject({ releaseId: 'release-2', detail: 'pending' }))
    await learning.loadWordDetails([key(0)])
    expect(track(0)?.detail).toBeUndefined()
  })

  it('refreshes the list only once while it still names the replaced Release', async () => {
    const { learning, state, key, track } = await loaded()
    state.answer = () => httpError(409, 'RELEASE_CHANGED')
    await learning.loadWordDetails([key(0)])
    await vi.waitFor(() => expect(state.lists).toBe(2))
    await vi.waitFor(() => expect(track(0)?.detail).toBe('pending'))
    await learning.loadWordDetails([key(0)])
    expect(track(0)?.detail).toBe('failed')
    expect(state.lists).toBe(2)
  })

  it('leaves the base meaning of a revoked Release', async () => {
    const { learning, state, key, track } = await loaded()
    state.answer = () => httpError(410, 'RELEASE_REVOKED')
    await learning.loadWordDetails([key(0)])
    expect(track(0)).toMatchObject({ availability: 'revoked' })
    expect(track(5)).toMatchObject({ availability: 'revoked' })
    expect(track(0)?.senses.length).toBeGreaterThan(0)
  })
})
