import type { BuddyCatalogItem, BuddyRepository, BuddyState } from '@/data/buddy/repository'
import type { LearningRemoteRequest } from '@/data/learning'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { HttpRequestError } from '@/api/request'
import { createFixtureBuddyBundleRepository, createRemoteBuddyBundleRepository } from '@/data/buddy/bundle-repository'
import { createBuddyFacade, describeBuddyOperationError } from '@/data/buddy/facade'
import { createFixtureBuddyRepository } from '@/data/buddy/fixture'
import { createRemoteBuddyRepository } from '@/data/buddy/repository'
import { buddyFormLabel } from '@/domain/buddy/forms'
import { describeBuddyAction } from '@/domain/buddy/page'

const fixtures = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')).fixtures as Array<{ name: string, body: unknown }>
function body(name: string) {
  const fixture = fixtures.find(item => item.name === name)
  if (!fixture)
    throw new Error(`Missing fixture ${name}`)
  return fixture.body
}

describe('buddy account data', () => {
  it('retains confirmed forms during an unchanged refresh, but invalidates changed catalog versions', async () => {
    const repository = createFixtureBuddyRepository()
    const facade = createBuddyFacade(repository, createFixtureBuddyBundleRepository())
    await facade.ensureCurrentBuddy()
    await facade.loadForms('timi')
    const details = facade.getSnapshot().formsByBuddy.timi
    await facade.load()
    expect(facade.getSnapshot().formsByBuddy.timi).toEqual(details)
    const original = repository.listCatalog
    repository.listCatalog = async () => (await original()).map(item => ({ ...item, forms: item.forms.map(form => ({ ...form, bundleVersion: 'changed' })) }))
    await facade.load()
    expect(facade.getSnapshot().formsByBuddy.timi).toBeUndefined()
  })
  it('renders the locked Server manifest envelope through the catalog identity', async () => {
    const repository: BuddyRepository = {
      ...createRemoteBuddyRepository({
        async request<T>(request: LearningRemoteRequest): Promise<T> {
          return body(request.path === '/api/v1/buddies' ? 'buddy-catalog' : 'claimed-default-buddy') as T
        },
      }),
    }
    const bundles = createRemoteBuddyBundleRepository({
      storage: { getStorageSync: () => undefined, setStorageSync: () => {} },
      transport(options) {
        options.success?.({ statusCode: 200, data: body('timi-base-asset-bundle') as Record<string, unknown>, header: {}, cookies: [] })
      },
    })
    const facade = createBuddyFacade(repository, bundles)
    await facade.load()
    const bundle = await facade.loadBundle('timi')
    expect(bundle).toMatchObject({ buddyId: 'timi', form: 'base', version: '131f7e7dbfd6', naturalCorner: 'bottom-right', entrance: { type: 'wall-peek' } })
    expect(bundle?.layers).toHaveLength(13)
    expect(bundle?.layers.every(layer => layer.url.startsWith('https://api.example.com/buddy-assets/'))).toBe(true)
  })

  it('uses the current formal routes and exact catalog prices and resolved URLs', async () => {
    const calls: LearningRemoteRequest[] = []
    const repository = createRemoteBuddyRepository({
      async request<T>(request: LearningRemoteRequest): Promise<T> {
        calls.push(request)
        const response = request.path === '/api/v1/buddies'
          ? body('buddy-catalog')
          : request.path.endsWith('/redemptions')
            ? body('redeemed-paid-buddy')
            : request.path.endsWith('/claims')
              ? body('claimed-default-buddy')
              : body('selected-historical-sunny-buddy')
        return response as T
      },
    }, () => 'buddy-test-idempotency-key')
    const catalog = await repository.listCatalog()
    expect(catalog).toHaveLength(9)
    expect(catalog.find(item => item.id === 'strawberry')?.pricePoints).toBe(20)
    expect(catalog.find(item => item.id === 'panda')?.pricePoints).toBe(120)
    expect(catalog[0].forms[0].assetBundleUrl).toContain('https://api.example.com/api/v1/buddies/')
    expect(await repository.claimFree()).toMatchObject({ currentBuddyId: 'timi' })
    expect(await repository.select('robot')).toMatchObject({ currentBuddyId: 'robot' })
    expect((await repository.redeem('strawberry')).state.owned.some(item => item.buddyId === 'strawberry')).toBe(true)
    expect(calls.slice(1).map(item => [item.method, item.path, item.body, item.headers])).toEqual([
      ['POST', '/api/v1/me/buddies/claims', {}, { 'Idempotency-Key': 'buddy-test-idempotency-key' }],
      ['PUT', '/api/v1/me/buddies/current', { buddyId: 'robot' }, { 'Idempotency-Key': 'buddy-test-idempotency-key' }],
      ['POST', '/api/v1/me/buddies/redemptions', { buddyId: 'strawberry' }, { 'Idempotency-Key': 'buddy-test-idempotency-key' }],
    ])
  })

  it('rejects late account results after switching repositories', async () => {
    let resolveState: ((state: BuddyState) => void) | undefined
    const repository: BuddyRepository = {
      ...createFixtureBuddyRepository(),
      listCatalog: async () => [],
      getState: () => new Promise(resolve => resolveState = resolve),
      claimFree: async () => ({ currentBuddyId: null, owned: [] }),
      select: async () => ({ currentBuddyId: null, owned: [] }),
      redeem: async () => ({ state: { currentBuddyId: null, owned: [] }, pointsBalance: 0, badgesGranted: [] }),
    }
    const facade = createBuddyFacade(repository, { loadBundle: async () => null })
    const pending = facade.load()
    facade.replaceRepository(repository)
    resolveState?.({ currentBuddyId: 'robot', owned: [] })
    await expect(pending).rejects.toThrow('账户已切换')
    expect(facade.getSnapshot()).toMatchObject({ ready: false, state: null, catalog: [] })
  })
})

describe('buddy facade behavior', () => {
  const catalog: BuddyCatalogItem[] = [
    {
      id: 'timi',
      name: 'Timi',
      kind: 'object',
      acquisition: 'free',
      pricePoints: 0,
      available: true,
      forms: [
        { formId: 'base', bundleVersion: 'v-base', assetBundleUrl: 'https://assets.example/timi/base.json' },
        { formId: 'scholar', bundleVersion: 'v-scholar', assetBundleUrl: 'https://assets.example/timi/scholar.json' },
      ],
    },
    {
      id: 'robot',
      name: '黄色机器人',
      kind: 'object',
      acquisition: 'free',
      pricePoints: 0,
      available: true,
      forms: [{ formId: 'base', bundleVersion: 'v-robot', assetBundleUrl: 'https://assets.example/robot/base.json' }],
    },
  ]
  const owned = (selectedFormId = 'base') => [
    { buddyId: 'timi', acquiredAt: '2026-09-27T00:00:00.000Z', selectedFormId },
    { buddyId: 'robot', acquiredAt: '2026-09-27T00:00:00.000Z', selectedFormId: 'base' },
  ]

  function harness(options: { selectedFormId?: string, selectFails?: boolean } = {}) {
    const requestedBundles: string[] = []
    const repository: BuddyRepository = {
      ...createFixtureBuddyRepository(),
      listCatalog: async () => catalog,
      getState: async () => ({ currentBuddyId: 'timi', owned: owned(options.selectedFormId) }),
      claimFree: async () => ({ currentBuddyId: 'timi', owned: owned(options.selectedFormId) }),
      async select(buddyId) {
        if (options.selectFails)
          throw new HttpRequestError({ kind: 'network', message: 'offline' })
        return { currentBuddyId: buddyId, owned: owned(options.selectedFormId) }
      },
      redeem: async () => ({ state: { currentBuddyId: 'timi', owned: owned() }, pointsBalance: 0, badgesGranted: [] }),
    }
    const facade = createBuddyFacade(repository, {
      async loadBundle(url, version) {
        requestedBundles.push(url)
        const [buddyId, form] = url.replace('https://assets.example/', '').replace('.json', '').split('/')
        return { buddyId, form, version } as BuddyBundle
      },
    })
    return { facade, requestedBundles }
  }

  it('adopts the state the Server returns after switching and tells subscribers', async () => {
    const { facade } = harness()
    await facade.load()
    const seen: Array<string | null | undefined> = []
    facade.subscribe(snapshot => seen.push(snapshot.state?.currentBuddyId))

    const snapshot = await facade.select('robot')

    expect(snapshot.state?.currentBuddyId).toBe('robot')
    expect(seen).toEqual(['robot'])
  })

  it('keeps the current buddy when a switch fails', async () => {
    const { facade } = harness({ selectFails: true })
    await facade.load()

    await expect(facade.select('robot')).rejects.toBeInstanceOf(HttpRequestError)
    expect(facade.getSnapshot().state?.currentBuddyId).toBe('timi')
  })

  it('loads the form the Server says is selected for the buddy', async () => {
    const { facade, requestedBundles } = harness({ selectedFormId: 'scholar' })
    await facade.load()

    await expect(facade.loadBundle('timi')).resolves.toMatchObject({ form: 'scholar', version: 'v-scholar' })
    expect(requestedBundles).toEqual(['https://assets.example/timi/scholar.json'])
    expect(facade.selectedForm('timi')?.formId).toBe('scholar')
  })

  it('shows nothing when the selected form is missing from the catalog', async () => {
    const { facade, requestedBundles } = harness({ selectedFormId: 'retired' })
    await facade.load()

    await expect(facade.loadBundle('timi')).resolves.toBeNull()
    expect(requestedBundles).toEqual([])
  })

  it('uses the base form for a catalog buddy that is not owned yet', async () => {
    const { facade } = harness()
    await facade.load()

    expect(facade.selectedForm('robot')?.formId).toBe('base')
  })
})

describe('buddy operation messages', () => {
  it.each([
    ['INSUFFICIENT_POINTS', '积分还不够，继续完成练习后再来。'],
    ['BUDDY_NOT_AVAILABLE', '这位伙伴暂时无法获得。'],
    ['BUDDY_NOT_OWNED', '请先获得这位伙伴。'],
  ])('explains %s in plain words', (code, message) => {
    expect(describeBuddyOperationError(new HttpRequestError({ kind: 'server', statusCode: 409, code, message: 'conflict' }))).toBe(message)
  })

  it('asks to sign in again after the session expires', () => {
    expect(describeBuddyOperationError(new HttpRequestError({ kind: 'unauthorized', statusCode: 401, message: 'expired' }))).toBe('登录已失效，请重新登录。')
  })

  it('falls back to a retry hint for anything else', () => {
    expect(describeBuddyOperationError(new Error('boom'))).toBe('操作暂时无法完成，请稍后重试。')
  })
})

describe('buddy form label', () => {
  it.each([
    ['base', '基础形态'],
    [undefined, '基础形态'],
    ['scholar', '进阶形态'],
  ])('names %s as %s', (formId, label) => {
    expect(buddyFormLabel(formId)).toBe(label)
  })
})

describe('buddy redemption', () => {
  function remote(onRedeem: (request: LearningRemoteRequest) => unknown) {
    const keys: string[] = []
    let id = 0
    const repository = createRemoteBuddyRepository({
      async request<T>(request: LearningRemoteRequest): Promise<T> {
        if (request.path === '/api/v1/me/buddies/redemptions') {
          keys.push(request.headers?.['Idempotency-Key'] ?? '')
          return onRedeem(request) as T
        }
        return body(request.path === '/api/v1/buddies' ? 'buddy-catalog' : 'claimed-default-buddy') as T
      },
    }, () => `key-${++id}`)
    return { repository, keys }
  }

  it('returns the ownership and the balance the Server confirmed', async () => {
    const { repository } = remote(() => body('redeemed-paid-buddy'))

    const result = await repository.redeem('strawberry')

    expect(result.pointsBalance).toBe(4)
    expect(result.state.owned.map(item => item.buddyId)).toEqual(['timi', 'strawberry'])
    expect(result.badgesGranted).toEqual(['firstBuddyRedemption'])
  })

  it('reads a response without granted medals as none', async () => {
    const { badgesGranted: _, ...older } = body('redeemed-paid-buddy') as { badgesGranted: string[] }
    const { repository } = remote(() => older)

    expect((await repository.redeem('strawberry')).badgesGranted).toEqual([])
  })

  it('retries an unanswered redemption with the same key so it is never charged twice', async () => {
    let attempts = 0
    const { repository, keys } = remote(() => {
      if (++attempts === 1)
        throw new HttpRequestError({ kind: 'network', message: 'offline' })
      return body('redeemed-paid-buddy')
    })

    await expect(repository.redeem('strawberry')).rejects.toBeInstanceOf(HttpRequestError)
    await repository.redeem('strawberry')
    await repository.redeem('strawberry')

    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[1])
  })

  it('starts a new redemption after the Server answered with an error', async () => {
    let attempts = 0
    const { repository, keys } = remote(() => {
      if (++attempts === 1)
        throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'INSUFFICIENT_POINTS', message: '积分不足' })
      return body('redeemed-paid-buddy')
    })

    await expect(repository.redeem('strawberry')).rejects.toMatchObject({ code: 'INSUFFICIENT_POINTS' })
    await repository.redeem('strawberry')

    expect(keys[0]).not.toBe(keys[1])
  })

  it('adopts the redemption in the facade and keeps ownership when it fails', async () => {
    let fail = true
    const { repository } = remote(() => {
      if (fail)
        throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'INSUFFICIENT_POINTS', message: '积分不足' })
      return body('redeemed-paid-buddy')
    })
    const facade = createBuddyFacade(repository, { loadBundle: async () => null })
    await facade.load()

    await expect(facade.redeem('strawberry')).rejects.toMatchObject({ code: 'INSUFFICIENT_POINTS' })
    expect(facade.getSnapshot().state?.owned.map(item => item.buddyId)).toEqual(['timi'])

    fail = false
    const result = await facade.redeem('strawberry')

    expect(result.pointsBalance).toBe(4)
    expect(result.snapshot.state?.owned.map(item => item.buddyId)).toEqual(['timi', 'strawberry'])
  })

  it('offers Sunny for its catalog price like the other paid buddies, and no redemption once owned', async () => {
    const { repository } = remote(() => body('redeemed-paid-buddy'))
    const sunny = (await repository.listCatalog()).find(item => item.name === 'Sunny')!

    expect(sunny).toMatchObject({ acquisition: 'redeem', pricePoints: 30, available: true })
    expect(describeBuddyAction(sunny, { currentBuddyId: 'timi', ownedIds: new Set(['timi']), balance: 40 }))
      .toEqual({ kind: 'redeem', label: '用 30 积分兑换', disabled: false })
    expect(describeBuddyAction(sunny, { currentBuddyId: 'timi', ownedIds: new Set(['timi', sunny.id]), balance: 40 }).kind)
      .toBe('select')
  })

  it('refreshes the buddies quietly when the Server says the buddy is already owned', async () => {
    let owned = false
    const getState = vi.fn(async (): Promise<BuddyState> => ({
      currentBuddyId: 'timi',
      owned: [
        { buddyId: 'timi', acquiredAt: '2026-11-01T00:00:00Z', selectedFormId: 'base' },
        ...(owned ? [{ buddyId: 'robot', acquiredAt: '2026-11-02T00:00:00Z', selectedFormId: 'base' }] : []),
      ],
    }))
    const repository: BuddyRepository = {
      listCatalog: async () => [],
      getState,
      claimFree: async () => getState(),
      select: async () => getState(),
      getForms: async () => { throw new Error('unused') },
      selectForm: async () => { throw new Error('unused') },
      redeem: async () => {
        owned = true
        throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'BUDDY_ALREADY_OWNED', message: '已经拥有该伙伴' })
      },
    }
    const facade = createBuddyFacade(repository, { loadBundle: async () => null })
    await facade.load()

    const result = await facade.redeem('robot')

    expect(result.pointsBalance).toBeNull()
    expect(result.snapshot.state?.owned.map(item => item.buddyId)).toEqual(['timi', 'robot'])
    expect(getState).toHaveBeenCalledTimes(2)
  })
})

describe('current buddy', () => {
  it('shows the current buddy of the account without claiming one', async () => {
    const facade = createBuddyFacade(createFixtureBuddyRepository(), createFixtureBuddyBundleRepository())

    await expect(facade.loadCurrentBundle()).resolves.toBeNull()
    expect(facade.getSnapshot().state).toEqual({ currentBuddyId: null, owned: [] })

    await facade.claimFree()
    await expect(facade.loadCurrentBundle()).resolves.toMatchObject({ buddyId: 'timi', naturalCorner: 'bottom-right' })
  })

  it('lets the Server grant its default buddy when a managing page finds none', async () => {
    const facade = createBuddyFacade(createFixtureBuddyRepository(), createFixtureBuddyBundleRepository())

    const snapshot = await facade.ensureCurrentBuddy()

    expect(snapshot.state?.currentBuddyId).toBe('timi')
    await expect(facade.ensureCurrentBuddy()).resolves.toMatchObject({ state: { currentBuddyId: 'timi' } })
  })
})
