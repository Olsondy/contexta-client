import type { LearningRemoteRequest } from '../src/data/learning'
import type { CardReadingLike, SetCardReadingLikeInput } from '../src/domain/card-reading-like'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { useCardReadingLike } from '../src/composables/useCardReadingLike'
import { createFixtureLearningRepository, createRemoteLearningRepository } from '../src/data/learning'
import {
  CardReadingLikeUnavailableError,
  formatLikeCount,
  likeAccessibleLabel,
} from '../src/domain/card-reading-like'

interface ContractFixture {
  name: string
  status: number
  body: { code?: string, message?: string, requestId?: string, like?: CardReadingLike }
}

function fixture(name: string): ContractFixture {
  const fixtures = (JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: Array<ContractFixture> }).fixtures
  const found = fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found
}

function fixtureError(name: string) {
  const { status, body } = fixture(name)
  return new HttpRequestError({ kind: 'server', message: body.message ?? '', statusCode: status, code: body.code, requestId: body.requestId, response: body })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const card = { word: 'cumbersome', releaseItemId: 'item-1' }

describe('like count format', () => {
  it('shows nothing for zero, the number below 1000, then floored K and M', () => {
    const cases: Array<[number, string]> = [
      [0, ''],
      [7, '7'],
      [999, '999'],
      [1000, '1K'],
      [1286, '1.2K'],
      [9999, '9.9K'],
      [10000, '10K'],
      [124300, '124K'],
      [999999, '999K'],
      [1000000, '1M'],
      [2400000, '2.4M'],
    ]
    for (const [count, label] of cases)
      expect(formatLikeCount(count)).toBe(label)
  })

  it('reads the full number to screen readers', () => {
    expect(likeAccessibleLabel({ count: 1286, likedByMe: false })).toBe('给这段语境点赞，1286 人觉得有帮助')
    expect(likeAccessibleLabel({ count: 1287, likedByMe: true })).toBe('取消点赞，1287 人觉得有帮助')
    expect(likeAccessibleLabel({ count: 0, likedByMe: false })).toBe('给这段语境点赞')
  })
})

describe('card reading like state', () => {
  function setup(load: () => Promise<CardReadingLike>, save: (input: SetCardReadingLikeInput) => Promise<CardReadingLike>) {
    let id = 0
    const onSaveFailed = vi.fn()
    const like = useCardReadingLike({ load, save, createId: () => `key-${++id}`, onSaveFailed })
    return { like, onSaveFailed }
  }

  it('cannot be tapped while loading and shows the loaded count', async () => {
    const loading = deferred<CardReadingLike>()
    const save = vi.fn()
    const { like } = setup(() => loading.promise, save)
    const bound = like.bind(card)
    expect(like.visible.value).toBe(true)
    expect(like.disabled.value).toBe(true)
    like.toggle()
    expect(save).not.toHaveBeenCalled()
    loading.resolve({ count: 1286, likedByMe: false })
    await bound
    expect(like.count.value).toBe(1286)
    expect(like.disabled.value).toBe(false)
  })

  it('likes and unlikes at once and settles on the Server result', async () => {
    const save = vi.fn(async (input: SetCardReadingLikeInput) => ({ count: input.liked ? 8 : 7, likedByMe: input.liked }))
    const { like } = setup(async () => ({ count: 7, likedByMe: false }), save)
    await like.bind(card)
    like.toggle()
    expect(like.likedByMe.value).toBe(true)
    expect(like.count.value).toBe(8)
    await flush()
    expect(save).toHaveBeenLastCalledWith({ ...card, liked: true, idempotencyKey: 'key-1' })
    like.toggle()
    expect(like.count.value).toBe(7)
    await flush()
    expect(save).toHaveBeenLastCalledWith({ ...card, liked: false, idempotencyKey: 'key-2' })
    expect(like.likedByMe.value).toBe(false)
  })

  it('reverts and reports a failed save', async () => {
    const { like, onSaveFailed } = setup(async () => ({ count: 7, likedByMe: false }), async () => {
      throw new Error('offline')
    })
    await like.bind(card)
    like.toggle()
    expect(like.count.value).toBe(8)
    await flush()
    expect(like.likedByMe.value).toBe(false)
    expect(like.count.value).toBe(7)
    expect(onSaveFailed).toHaveBeenCalledOnce()
  })

  it('sends one follow-up only when rapid taps end on a different state', async () => {
    const first = deferred<CardReadingLike>()
    const save = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ count: 7, likedByMe: false })
    const { like } = setup(async () => ({ count: 7, likedByMe: false }), save)
    await like.bind(card)
    like.toggle()
    like.toggle()
    like.toggle()
    expect(like.likedByMe.value).toBe(true)
    first.resolve({ count: 8, likedByMe: true })
    await flush()
    expect(save).toHaveBeenCalledOnce()

    like.toggle()
    like.toggle()
    like.toggle()
    await flush()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ liked: false }))
    expect(like.count.value).toBe(7)
  })

  it('drops late results of a previous card', async () => {
    const first = deferred<CardReadingLike>()
    const load = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ count: 0, likedByMe: false })
    const { like } = setup(load, vi.fn())
    void like.bind(card)
    await like.bind({ word: 'abandon', releaseItemId: 'item-2' })
    first.resolve({ count: 1286, likedByMe: true })
    await flush()
    expect(like.count.value).toBe(0)
    expect(like.likedByMe.value).toBe(false)
  })

  it('hides for unavailable or missing readings and lets a failed load be tapped', async () => {
    const hidden = setup(async () => {
      throw new CardReadingLikeUnavailableError()
    }, vi.fn())
    await hidden.like.bind(card)
    expect(hidden.like.visible.value).toBe(false)
    await hidden.like.bind(null)
    expect(hidden.like.visible.value).toBe(false)

    const save = vi.fn(async () => ({ count: 3, likedByMe: true }))
    const failed = setup(async () => {
      throw new Error('offline')
    }, save)
    await failed.like.bind(card)
    expect(failed.like.visible.value).toBe(true)
    expect(failed.like.count.value).toBeNull()
    failed.like.toggle()
    await flush()
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ liked: true }))
    expect(failed.like.count.value).toBe(3)
  })
})

describe('remote card reading like', () => {
  function remote(response: () => Promise<unknown>) {
    const requests: LearningRemoteRequest[] = []
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        requests.push(request)
        return await response() as Response
      },
    })
    return { repository, requests }
  }

  it('reads, likes and unlikes the Release Item reading', async () => {
    const bodies = [fixture('card-reading-like-not-liked'), fixture('card-reading-like-liked'), fixture('card-reading-like-unliked')]
    const { repository, requests } = remote(async () => bodies.shift()!.body)
    expect(await repository.getCardReadingLike!(card)).toEqual({ count: 1286, likedByMe: false })
    expect(await repository.setCardReadingLike!({ ...card, liked: true, idempotencyKey: 'key-1' })).toEqual({ count: 1287, likedByMe: true })
    expect(await repository.setCardReadingLike!({ ...card, liked: false, idempotencyKey: 'key-2' })).toEqual({ count: 1286, likedByMe: false })
    expect(requests).toEqual([
      { method: 'GET', path: '/api/v1/release-items/item-1/card-reading/like' },
      { method: 'PUT', path: '/api/v1/release-items/item-1/card-reading/like', headers: { 'Idempotency-Key': 'key-1' } },
      { method: 'DELETE', path: '/api/v1/release-items/item-1/card-reading/like', headers: { 'Idempotency-Key': 'key-2' } },
    ])
  })

  it('treats a missing, revoked or replaced Release Item as unavailable', async () => {
    for (const name of ['card-reading-like-revoked', 'card-reading-like-not-found', 'card-reading-like-release-changed']) {
      const { repository } = remote(async () => {
        throw fixtureError(name)
      })
      await expect(repository.setCardReadingLike!({ ...card, liked: true, idempotencyKey: 'key-1' }))
        .rejects
        .toBeInstanceOf(CardReadingLikeUnavailableError)
    }
    const { repository, requests } = remote(async () => ({}))
    await expect(repository.getCardReadingLike!({ word: 'cumbersome' })).rejects.toBeInstanceOf(CardReadingLikeUnavailableError)
    expect(requests).toEqual([])
  })

  it('keeps other failures retryable', async () => {
    const { repository } = remote(async () => {
      throw new HttpRequestError({ kind: 'network', message: 'offline' })
    })
    await expect(repository.getCardReadingLike!(card)).rejects.toBeInstanceOf(HttpRequestError)
  })
})

describe('mock card reading like', () => {
  it('starts from a deterministic sample and counts the learner once', async () => {
    const repository = createFixtureLearningRepository()
    const initial = await repository.getCardReadingLike!({ word: 'prized' })
    expect([0, 7, 1286]).toContain(initial.count)
    const liked = await repository.setCardReadingLike!({ word: 'prized', liked: true, idempotencyKey: 'key-1' })
    expect(liked).toEqual({ count: initial.count + 1, likedByMe: true })
    expect(await repository.setCardReadingLike!({ word: 'prized', liked: true, idempotencyKey: 'key-2' })).toEqual(liked)
    expect(await repository.setCardReadingLike!({ word: 'prized', liked: false, idempotencyKey: 'key-3' })).toEqual(initial)
  })
})
