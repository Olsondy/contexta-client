import type { ServerOperationResponse } from '../src/api/generated/server-api'
import type { LearningRemoteRequest } from '../src/data/learning'
import type { WordbookEntitlement } from '../src/domain/entitlements'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HttpRequestError } from '../src/api/request'
import { createRemoteLearningRepository, LEARNING_API_PATHS } from '../src/data/learning'
import { describeEntitlements, describeMembership, formatRedemptionCode, RedemptionError, renewalTerm } from '../src/domain/entitlements'
import { hasPaidWordbook } from '../src/domain/wordbook-access'
import { describeWordbookDetail } from '../src/domain/wordbook-detail'

interface ContractFixture {
  name: string
  status: number
  body: unknown
}

function fixture(name: string): ContractFixture {
  const found = (JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')) as { fixtures: ContractFixture[] }).fixtures.find(item => item.name === name)
  if (!found)
    throw new Error(`required Server fixture is missing: ${name}`)
  return found
}

function body<Response>(name: string): Response {
  return fixture(name).body as Response
}

function httpError(name: string): HttpRequestError {
  const { status, body: error } = fixture(name) as { status: number, body: { code: string, message: string } }
  return new HttpRequestError({ kind: 'server', statusCode: status, code: error.code, message: error.message })
}

describe('wordbook entitlements over the locked contract', () => {
  it('lists entitlements with their membership length', async () => {
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        expect(request.path).toBe(LEARNING_API_PATHS.entitlements)
        return body<Response>('my-entitlements')
      },
    })
    const entitlements = await repository.listEntitlements!()
    expect(entitlements.map(item => [item.scope.type, item.durationDays])).toEqual([['allPaid', 90], ['wordbook', null]])
    expect(entitlements[1].scope).toEqual({ type: 'wordbook', wordbookId: '20000000-0000-4000-8000-000000000002', wordbookTitle: '职场英语' })
  })

  it('redeems with an idempotency key and names every refusal', async () => {
    let refusal: string | null = null
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        expect(request.path).toBe(LEARNING_API_PATHS.redemptions)
        expect(request.headers?.['Idempotency-Key']).toBe('key-1')
        if (refusal)
          throw httpError(refusal)
        return body<Response>('redeem-code-season-pass')
      },
    })
    await expect(repository.redeemEntitlementCode!({ code: 'K7QM4XRT9PHD', idempotencyKey: 'key-1' }))
      .resolves
      .toMatchObject({ entitlement: { scope: { type: 'allPaid' }, durationDays: 90 }, badgesGranted: [] })
    for (const [name, reason] of [
      ['redeem-code-invalid', 'invalid'],
      ['redeem-code-expired', 'expired'],
      ['redeem-code-already-owned', 'owned'],
      ['redeem-code-rate-limited', 'limited'],
    ]) {
      refusal = name
      await expect(repository.redeemEntitlementCode!({ code: 'K7QM4XRT9PHD', idempotencyKey: 'key-1' }))
        .rejects
        .toEqual(new RedemptionError(reason as RedemptionError['reason']))
    }
  })

  it('returns the medals a code redemption granted, and none on its replay', async () => {
    let name = 'redeem-code-yearly-membership-medal'
    const repository = createRemoteLearningRepository({
      request: async <Response>() => body<Response>(name),
    })
    const first = await repository.redeemEntitlementCode!({ code: 'K7QM4XRT9PHD', idempotencyKey: 'key-1' })
    expect(first).toMatchObject({ entitlement: { scope: { type: 'allPaid' }, durationDays: 365 }, badgesGranted: ['yearlyMembershipActivated'] })
    name = 'redeem-code-yearly-membership-replay'
    expect((await repository.redeemEntitlementCode!({ code: 'K7QM4XRT9PHD', idempotencyKey: 'key-1' })).badgesGranted).toEqual([])
  })

  it('reads the medals of a granted order and treats a missing list as none', async () => {
    let response: unknown = body('store-order-yearly-membership-medal')
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        expect(request.path).toBe(LEARNING_API_PATHS.storeOrder('order-1'))
        return response as Response
      },
    })
    const order = await repository.getStoreOrder!('order-1')
    expect(order).toMatchObject({ status: 'granted', entitlement: { scope: { type: 'allPaid' }, durationDays: 365 }, badgesGranted: ['yearlyMembershipActivated'] })
    response = body('store-order-granted')
    expect((await repository.getStoreOrder!('order-1')).badgesGranted).toEqual([])
    const { badgesGranted: _, ...older } = body<{ badgesGranted: string[] }>('store-order-yearly-membership-medal')
    response = older
    expect((await repository.getStoreOrder!('order-1')).badgesGranted).toEqual([])
  })

  it('reads only the summary of locked words and keeps their senses', async () => {
    const wordbooks = body<ServerOperationResponse<'listMyWordbooks'>>('learner-wordbooks-with-and-without-history')
    const paid = wordbooks.items.find(item => item.accessTier === 'paid')!
    const releaseItem = body<ServerOperationResponse<'getReleaseItem'>>('public-release-item-with-both-question-types')
    const summary = {
      learningPriority: releaseItem.learningPriority,
      pronunciation: releaseItem.pronunciation,
      questionCount: releaseItem.questions.length,
      senses: releaseItem.senses,
    }
    const fetched: string[] = []
    const repository = createRemoteLearningRepository({
      request: async <Response>(request: LearningRemoteRequest) => {
        if (request.path === LEARNING_API_PATHS.personalWordbooks)
          return { ...wordbooks, items: [paid] } as Response
        if (request.path === LEARNING_API_PATHS.releaseItems(paid.wordbookId)) {
          return {
            clientSchemaVersion: 'client-content.v2',
            items: [
              { ...summary, access: 'trial', position: 1, releaseItemId: 'trial-item', word: 'trial', wordId: 'trial-word' },
              // The entitlement ended after the list was read: the card read is refused.
              { ...summary, access: 'trial', position: 2, releaseItemId: 'refused-item', word: 'refused', wordId: 'refused-word' },
              { ...summary, access: 'paid', position: 13, releaseItemId: 'paid-item', word: 'paid', wordId: 'paid-word' },
            ],
            nextCursor: null,
            releaseId: paid.releaseId,
            requestId: 'request-items',
            totalWordCount: 3,
            wordbookId: paid.wordbookId,
          } as Response
        }
        if (request.path === LEARNING_API_PATHS.bookmarks)
          return { items: [] } as Response
        fetched.push(request.path)
        if (request.path === LEARNING_API_PATHS.releaseItem('refused-item'))
          throw httpError('training-session-wordbook-access-required')
        return { ...releaseItem, releaseItemId: 'trial-item', word: 'trial', wordbookId: paid.wordbookId } as Response
      },
    })
    const tracks = await repository.listWordTracks(paid.wordbookId)
    expect(tracks.map(track => track.word)).toEqual(['trial', 'refused'])
    await expect(repository.loadWordTrack!({ wordbookId: paid.wordbookId, word: 'refused' })).rejects.toMatchObject({ code: 'WORDBOOK_ACCESS_REQUIRED' })
    expect(fetched).not.toContain(LEARNING_API_PATHS.releaseItem('paid-item'))
    // A saved word that is locked again can still be removed from the saved list.
    await repository.setBookmark({ wordbookId: paid.wordbookId, word: 'paid', bookmarked: false, changedAt: '2026-12-29T00:00:00.000Z' })
    expect(fetched).toContain(LEARNING_API_PATHS.bookmark('paid-word'))
    const locked = repository.listLockedWords!(paid.wordbookId)
    expect(locked.map(word => word.word).sort()).toEqual(['paid', 'refused'])
    const paidWord = locked.find(word => word.word === 'paid')!
    expect(paidWord.senses.length).toBe(releaseItem.senses.length)
    expect(paidWord).toMatchObject({ phonetics: { us: releaseItem.pronunciation.us }, questionCount: releaseItem.questions.length })
    expect(tracks[0].position).toBe(1)
  })
})

describe('entitlement presentation', () => {
  const membership = (entitlementId: string, durationDays: number, expiresAt: string): WordbookEntitlement => ({
    entitlementId,
    scope: { type: 'allPaid' },
    startsAt: '2026-12-01T00:00:00.000Z',
    expiresAt,
    durationDays,
    source: 'redemption',
  })

  it('reads chained memberships as one row ending at the latest expiry', () => {
    const rows = describeEntitlements([
      membership('quarter', 90, '2027-03-01T04:00:00.000Z'),
      membership('year', 365, '2028-03-01T04:00:00.000Z'),
      { entitlementId: 'book', scope: { type: 'wordbook', wordbookId: 'w', wordbookTitle: '职场英语' }, startsAt: '2026-12-01T00:00:00.000Z', expiresAt: null, durationDays: null, source: 'grant' },
    ])
    expect(rows).toEqual([
      { key: 'membership', title: '会员', detail: '全部付费词本 · 2028年3月1日到期' },
      { key: 'book', title: '职场英语', detail: '永久' },
    ])
  })

  it('reads the current membership through renewals and ignores single wordbooks', () => {
    const now = new Date('2026-12-02T08:00:00.000Z')
    const quarter = membership('quarter', 90, '2027-01-18T04:00:00.000Z')
    const renewal = { ...membership('renewal', 90, '2027-04-18T04:00:00.000Z'), startsAt: '2027-01-18T04:00:00.000Z' }
    expect(describeMembership([quarter, renewal], now)).toEqual({ name: '季度会员', expiresAt: '2027-04-18T04:00:00.000Z', term: '2027年4月18日到期' })
    const year = { ...membership('year', 365, '2028-01-18T04:00:00.000Z'), startsAt: '2027-01-18T04:00:00.000Z' }
    expect(describeMembership([quarter, year], now)?.name).toBe('会员')
    // A renewal that has not started yet is not a membership on its own.
    expect(describeMembership([renewal], now)).toBeNull()
    expect(describeMembership([{ entitlementId: 'book', scope: { type: 'wordbook', wordbookId: 'w', wordbookTitle: '职场英语' }, startsAt: '2026-12-01T00:00:00.000Z', expiresAt: null, durationDays: null, source: 'purchase' }], now)).toBeNull()
  })

  it('dates a renewal from the end of the current membership chain', () => {
    // The Server extends the furthest expiry by whole days, so a yearly member buying a quarter keeps one membership.
    expect(renewalTerm({ expiresAt: '2027-12-21T04:00:00.000Z' }, 90)).toBe('2028年3月20日到期')
    expect(renewalTerm({ expiresAt: '2027-12-21T04:00:00.000Z' }, 365)).toBe('2028年12月20日到期')
    expect(renewalTerm({ expiresAt: '' }, 90)).toBe('')
  })

  it('formats a code as it is typed', () => {
    expect(formatRedemptionCode('k7qm 4xrt-9phdXYZ')).toBe('K7QM-4XRT-9PHD')
    expect(formatRedemptionCode('k7q')).toBe('K7Q')
  })

  it('shows the trial progress of a paid wordbook without an entitlement', () => {
    const base = { title: '职场英语', completedWordCount: 20, vocabularyTotal: 500, hasLearningRecord: true, accessTier: 'paid' as const, trialWordCount: 12 }
    expect(describeWordbookDetail({ ...base, learnable: 'trial' }, new Date()).access)
      .toEqual({ kind: 'trial', trialWordCount: 12, trialCompleted: 12, total: 500 })
    expect(describeWordbookDetail({ ...base, learnable: 'all', accessExpiresAt: null }, new Date()).access)
      .toEqual({ kind: 'unlocked', term: '永久' })
    expect(describeWordbookDetail({ ...base, accessTier: 'free' }, new Date()).access).toBeNull()
  })
})

describe('membership entries', () => {
  it('needs a published paid wordbook in the catalog', () => {
    expect(hasPaidWordbook([])).toBe(false)
    expect(hasPaidWordbook([{ accessTier: 'free', availability: 'available' }, {}])).toBe(false)
    expect(hasPaidWordbook([{ accessTier: 'paid', availability: 'revoked' }])).toBe(false)
    expect(hasPaidWordbook([{ accessTier: 'free' }, { accessTier: 'paid', availability: 'available' }])).toBe(true)
  })
})
