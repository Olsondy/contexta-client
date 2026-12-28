import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createRemoteLearningRepository, LEARNING_API_PATHS } from '../src/data/learning'

function body<Response>(name: string): Response {
  const { fixtures } = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: Array<{ name: string, body: unknown }> }
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found.body as Response
}

function setup(count: number) {
  const wordbooks = body<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
  const wordbook = wordbooks.items.find(item => item.accessTier === 'free')!
  const releaseItem = body<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
  const state = { releaseId: 'release-1', reads: [] as string[], active: 0, peak: 0, failOn: '' }
  const repository = createRemoteLearningRepository({
    request: async <Response>(request: LearningRemoteRequest) => {
      if (request.path === LEARNING_API_PATHS.personalWordbooks)
        return { ...wordbooks, items: [wordbook] } as Response
      if (request.path === LEARNING_API_PATHS.releaseItems(wordbook.wordbookId)) {
        return {
          items: Array.from({ length: count }, (_, index) => ({
            access: 'free',
            learningPriority: releaseItem.learningPriority,
            position: index + 1,
            pronunciation: releaseItem.pronunciation,
            questionCount: releaseItem.questions.length,
            releaseItemId: `${state.releaseId}-${index}`,
            senses: releaseItem.senses,
            word: `word-${index}`,
            wordId: `id-${index}`,
          })),
          nextCursor: null,
          releaseId: state.releaseId,
        } as Response
      }
      const id = Array.from({ length: count }, (_, index) => `${state.releaseId}-${index}`)
        .find(item => request.path === LEARNING_API_PATHS.releaseItem(item))!
      state.reads.push(id)
      state.peak = Math.max(state.peak, ++state.active)
      const index = Number(id.split('-').pop())
      // Later items answer first, so the order has to come from the list.
      await new Promise(resolve => setTimeout(resolve, 6 - index % 6))
      state.active -= 1
      if (id === state.failOn)
        throw new Error('network')
      return { ...releaseItem, releaseId: state.releaseId, releaseItemId: id, word: `word-${index}`, wordbookId: wordbook.wordbookId } as Response
    },
  })
  return { repository, state, wordbookId: wordbook.wordbookId }
}

describe('release item loading', () => {
  it('reads items in parallel within the request limit and keeps the Release order', async () => {
    const { repository, state, wordbookId } = setup(20)
    const tracks = await repository.listWordTracks(wordbookId)
    expect(tracks.map(track => track.word)).toEqual(Array.from({ length: 20 }, (_, index) => `word-${index}`))
    expect(state.peak).toBe(6)
  })

  it('reads each item once across simultaneous and later lists', async () => {
    const { repository, state, wordbookId } = setup(8)
    await Promise.all([repository.listWordTracks(wordbookId), repository.listWordTracks(wordbookId)])
    await repository.listWordTracks(wordbookId)
    expect(state.reads).toHaveLength(8)
  })

  it('reads the items of a new Release instead of reusing the old ones', async () => {
    const { repository, state, wordbookId } = setup(3)
    await repository.listWordTracks(wordbookId)
    state.releaseId = 'release-2'
    const tracks = await repository.listWordTracks(wordbookId)
    expect(tracks.every(track => track.releaseId === 'release-2')).toBe(true)
    expect(state.reads).toHaveLength(6)
  })

  it('fails as a whole, stops starting reads, and recovers on retry', async () => {
    const { repository, state, wordbookId } = setup(20)
    state.failOn = 'release-1-5'
    await expect(repository.listWordTracks(wordbookId)).rejects.toThrow('network')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(state.reads.length).toBeLessThan(20)
    state.failOn = ''
    expect(await repository.listWordTracks(wordbookId)).toHaveLength(20)
  })
})
