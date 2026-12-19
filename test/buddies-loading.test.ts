import type { ComputedRef, Ref } from 'vue'
import type { BuddyForm, BuddyForms, BuddyRepository, BuddyState } from '@/data/buddy/repository'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'
import { createBuddyFacade, describeBuddyOperationError } from '@/data/buddy/facade'
import { buddyFormAction, buddyFormLabel } from '@/domain/buddy/forms'
import * as buddyPage from '@/domain/buddy/page'
import { testWallPeekEntrance } from './helpers/buddy-bundle'

const script = readFileSync('src/pages/buddies/index.vue', 'utf8').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)![1]
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?$/gm, '')
const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
const cleanup: (() => void)[] = []
afterEach(() => cleanup.splice(0).forEach(stop => stop()))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function form(buddyId: string, formId = 'base', version = 'v1'): BuddyForm {
  return { formId, name: formId, bundleVersion: version, assetBundleUrl: `https://assets.example.com/${buddyId}/${formId}/${version}.json` }
}

function bundle(buddyId: string, formId = 'base', version = 'v1'): BuddyBundle {
  return {
    buddyId,
    form: formId,
    version,
    canvas: 100,
    background: '#abcdef',
    naturalCorner: 'bottom-right',
    entrance: testWallPeekEntrance(),
    layers: [{ role: 'body', url: `https://assets.example.com/${buddyId}/${formId}/${version}/body.svg`, z: 0, pivot: { x: 50, y: 100 } }],
  }
}

interface PageApi {
  load: () => Promise<void>
  loadBundles: (ids?: string[]) => Promise<void>
  loadSelectedForms: () => Promise<void>
  refreshBalance: () => Promise<void>
  retryStage: () => void
  showForm: (index: number) => void
  bundles: Ref<Record<string, BuddyBundle | null>>
  bundleLoadingIds: Ref<ReadonlySet<string>>
  bundlesLoading: ComputedRef<boolean>
  stageBundle: ComputedRef<BuddyBundle | null>
  slideBundle: (index: number) => BuddyBundle | null
  stageForms: ComputedRef<{ formId: string }[]>
  stageLoading: ComputedRef<boolean>
  previewLoading: Ref<boolean>
  previewBundles: Ref<Record<string, BuddyBundle | null>>
  loading: Ref<boolean>
  formsLoadingId: Ref<string | null>
  formsError: Ref<string>
  error: Ref<string>
  balance: Ref<number | null>
}

async function setup() {
  const scope = effectScope()
  cleanup.push(() => scope.stop())
  const account = { currentAccount: ref({ id: 'first' }) }
  let version = 'v1'
  const catalog = () => ['alpha', 'beta', 'gamma'].map(id => ({
    id,
    name: id,
    kind: 'object' as const,
    acquisition: 'free' as const,
    pricePoints: 0,
    available: true,
    forms: id === 'alpha' ? [form(id, 'base', version), form(id, 'advanced', version)] : [form(id, 'base', version)],
  }))
  const state = (): BuddyState => ({ currentBuddyId: 'alpha', owned: [{ buddyId: 'alpha', acquiredAt: '2026-11-06T00:00:00Z', selectedFormId: 'base' }] })
  const details = (): BuddyForms => ({
    buddyId: 'alpha',
    accountLevel: 10,
    selectedFormId: 'base',
    forms: catalog()[0].forms.map(item => ({ ...item, name: item.formId, requiredLevel: null, unlocked: true, unlockedAt: null, available: true })),
  })
  const repository = {
    listCatalog: vi.fn(async () => catalog()),
    getState: vi.fn(async () => state()),
    getForms: vi.fn(async () => details()),
    claimFree: vi.fn(async () => state()),
    select: vi.fn(async () => state()),
    selectForm: vi.fn(async () => details()),
    redeem: vi.fn(async () => ({ state: state(), pointsBalance: 10, badgesGranted: [] })),
  } satisfies BuddyRepository
  const bundleRepository = {
    loadBundle: vi.fn(async (url: string, expectedVersion?: string): Promise<BuddyBundle | null> => {
      const [, id, formId] = new URL(url).pathname.split('/')
      return bundle(id, formId, expectedVersion)
    }),
  }
  const buddies = createBuddyFacade(repository, bundleRepository)
  await buddies.load()
  // Mirror useBuddyData's synchronous repository replacement, using the real facade's guards.
  scope.run(() => watch(() => account.currentAccount.value.id, () => buddies.replaceRepository(repository), { flush: 'sync' }))
  const growth = ref({ pointsBalance: 20 })
  const learning = {
    loadGrowth: vi.fn(async () => growth.value),
    getSnapshot: () => ({ growth: growth.value }),
  }
  const mounted: (() => void)[] = []
  const bootstrap = vi.fn(async () => {})
  const api = scope.run(() => runInNewContext(`${compiled}\n({
    load, loadBundles: ids => loadBundles(accountVersion, ids),
    loadSelectedForms: () => loadSelectedForms(accountVersion),
    refreshBalance: () => refreshBalance(accountVersion), retryStage, showForm,
    bundles, bundleLoadingIds, bundlesLoading, stageBundle, slideBundle, stageForms, stageLoading,
    previewLoading, previewBundles, loading, formsLoadingId, formsError, error, balance
  })`, {
    ...buddyPage,
    ref,
    computed,
    watch,
    buddyFormAction,
    buddyFormLabel,
    describeBuddyOperationError,
    definePage: () => {},
    usePageCanvas: () => ref(''),
    onMounted: (callback: () => void) => mounted.push(callback),
    onUnmounted: (callback: () => void) => cleanup.push(callback),
    onShow: () => {},
    onHide: () => {},
    onPageScroll: () => {},
    uni: { getWindowInfo: () => ({ windowWidth: 390 }) },
    useAccountStore: () => account,
    useBuddyData: () => buddies,
    useLearningData: () => learning,
    useBadgeCelebrations: () => ({ getAccountId: () => account.currentAccount.value.id, celebrateGrant: () => {} }),
    useBuddyBundleRepository: () => bundleRepository,
    usePageEntranceMotion: () => ({ pageEntering: ref(false), motionAllowed: false }),
    useAppHeaderScroll: () => ({}),
    useCountUp: () => ({ displayed: ref(null), countTo: () => {} }),
    bootstrapApplication: bootstrap,
    showToast: vi.fn(),
  })) as PageApi
  scope.run(() => mounted.forEach(callback => callback()))
  return {
    api,
    account,
    buddies,
    repository,
    bundleRepository,
    learning,
    growth,
    details,
    setVersion: (next: string) => {
      version = next
    },
  }
}

async function settle() {
  for (let i = 0; i < 16; i++)
    await nextTick()
}

describe('buddy page independent loading', () => {
  it('publishes each successful or failed bundle without waiting for other buddies', async () => {
    const { api, bundleRepository } = await setup()
    const slow = deferred<BuddyBundle | null>()
    bundleRepository.loadBundle.mockImplementation(async (url) => {
      if (url.includes('/beta/'))
        return slow.promise
      return url.includes('/gamma/') ? null : bundle('alpha')
    })
    const loading = api.loadBundles()
    await settle()
    expect(api.bundles.value.alpha).toMatchObject({ buddyId: 'alpha', version: 'v1' })
    expect(api.bundles.value.gamma).toBeNull()
    expect(api.bundles.value).not.toHaveProperty('beta')
    expect([...api.bundleLoadingIds.value]).toEqual(['beta'])
    slow.resolve(bundle('beta'))
    await loading
    expect(api.bundles.value.beta?.buddyId).toBe('beta')
    expect(api.bundleLoadingIds.value.size).toBe(0)
  })

  it('retains the confirmed object on same-identity refresh and null, but invalidates a changed version', async () => {
    const { api, buddies, bundleRepository, setVersion } = await setup()
    await api.loadBundles(['alpha'])
    const confirmed = api.stageBundle.value
    await api.loadBundles(['alpha'])
    expect(api.stageBundle.value).toBe(confirmed)
    bundleRepository.loadBundle.mockResolvedValue(null)
    await api.loadBundles(['alpha'])
    expect(api.stageBundle.value).toBe(confirmed)
    setVersion('v2')
    await buddies.load()
    await api.loadBundles(['alpha'])
    expect(api.bundles.value.alpha).toBeNull()
    expect(api.stageBundle.value).toBeNull()
  })

  it('ignores an older bundle completion and keeps the newer attempt loading', async () => {
    const { api, bundleRepository } = await setup()
    const old = deferred<BuddyBundle | null>()
    const current = deferred<BuddyBundle | null>()
    bundleRepository.loadBundle.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const oldRead = api.loadBundles(['alpha'])
    const newRead = api.loadBundles(['alpha'])
    old.resolve(bundle('alpha'))
    await oldRead
    expect(api.bundles.value).not.toHaveProperty('alpha')
    expect(api.bundlesLoading.value).toBe(true)
    current.resolve(bundle('alpha'))
    await newRead
    expect(api.stageBundle.value?.buddyId).toBe('alpha')
    expect(api.bundlesLoading.value).toBe(false)
  })

  it('keeps the current art object and form key continuously when multiple forms arrive late', async () => {
    const { api, repository, bundleRepository, details } = await setup()
    const forms = deferred<BuddyForms>()
    repository.getForms.mockReturnValueOnce(forms.promise)
    await api.load()
    await settle()
    const confirmed = api.stageBundle.value
    expect(confirmed).not.toBeNull()
    expect(api.stageForms.value.map(item => item.formId)).toEqual(['base'])
    const observations: (BuddyBundle | null)[] = []
    const keys: string[] = []
    const stop = watch(() => [api.stageBundle.value, api.stageForms.value] as const, ([art, items]) => {
      observations.push(art)
      keys.push(items[0]?.formId ?? '')
    }, { flush: 'sync' })
    cleanup.push(stop)
    forms.resolve(details())
    await settle()
    expect(api.stageForms.value.map(item => item.formId)).toEqual(['base', 'advanced'])
    expect(api.stageBundle.value).toBe(confirmed)
    expect(observations.length).toBeGreaterThan(0)
    expect(observations.every(art => art === confirmed)).toBe(true)
    expect(keys.every(key => key === 'base')).toBe(true)
    expect(api.previewLoading.value).toBe(false)
    // Neighbouring forms are preloaded for the swipe without replacing the current art.
    expect(bundleRepository.loadBundle.mock.calls.some(([url]) => url.includes('/advanced/'))).toBe(true)
  })

  it('preloads neighbouring forms so a swipe carries their art instead of an empty panel', async () => {
    const { api, buddies } = await setup()
    await api.loadBundles(['alpha'])
    await buddies.loadForms('alpha')
    await settle()
    const base = api.stageBundle.value
    expect(base?.form).toBe('base')
    expect(api.slideBundle(0)).toBe(base)
    const neighbour = api.slideBundle(1)
    expect(neighbour?.form).toBe('advanced')
    api.showForm(1)
    await settle()
    // The swiped-in slide keeps the very object it was rendered with, so its art is not remounted.
    expect(api.slideBundle(1)).toBe(neighbour)
    expect(api.stageBundle.value).toBe(neighbour)
    expect(api.previewLoading.value).toBe(false)
  })

  it('retries a failed preview while the current form bundle is still pending', async () => {
    const { api, buddies, bundleRepository } = await setup()
    await api.loadBundles(['alpha'])
    const slowCurrent = deferred<BuddyBundle | null>()
    const retry = deferred<BuddyBundle | null>()
    let previewAttempts = 0
    // The preload and the load on swiping in both fail; only the explicit retry succeeds.
    bundleRepository.loadBundle.mockImplementation(async (url) => {
      if (url.includes('/advanced/'))
        return ++previewAttempts <= 2 ? null : retry.promise
      return slowCurrent.promise
    })
    await buddies.loadForms('alpha')
    await settle()
    const loading = api.loadBundles(['alpha'])
    api.showForm(1)
    await settle()
    expect(previewAttempts).toBe(2)
    expect(api.stageBundle.value).toBeNull()
    expect(api.bundlesLoading.value).toBe(true)
    expect(api.stageLoading.value).toBe(false)
    api.retryStage()
    expect(previewAttempts).toBe(3)
    expect(api.stageLoading.value).toBe(true)
    retry.resolve(bundle('alpha', 'advanced'))
    await settle()
    expect(api.stageBundle.value?.form).toBe('advanced')
    expect(api.stageLoading.value).toBe(false)
    expect(api.bundlesLoading.value).toBe(true)
    slowCurrent.resolve(bundle('alpha'))
    await loading
  })

  it('retries ordinary stage art directly while another buddy is pending', async () => {
    const { api, repository, bundleRepository } = await setup()
    const slow = deferred<BuddyBundle | null>()
    let attempts = 0
    bundleRepository.loadBundle.mockImplementation(async (url) => {
      if (url.includes('/beta/'))
        return slow.promise
      return ++attempts === 1 ? null : bundle('alpha')
    })
    const loading = api.loadBundles(['alpha', 'beta'])
    await settle()
    expect(api.stageBundle.value).toBeNull()
    expect(api.stageLoading.value).toBe(false)
    const catalogReads = repository.listCatalog.mock.calls.length
    api.retryStage()
    await settle()
    expect(api.stageBundle.value?.buddyId).toBe('alpha')
    expect(api.bundleLoadingIds.value.has('beta')).toBe(true)
    expect(repository.listCatalog).toHaveBeenCalledTimes(catalogReads)
    expect(repository.getForms).not.toHaveBeenCalled()
    slow.resolve(bundle('beta'))
    await loading
  })

  it('isolates old-account art, forms, balance and finalizers while the new account loads', async () => {
    const { api, account, repository, bundleRepository, learning, growth, setVersion, details } = await setup()
    const oldArt = deferred<BuddyBundle | null>()
    const oldForms = deferred<BuddyForms>()
    const oldGrowth = deferred<{ pointsBalance: number }>()
    const currentArt = deferred<BuddyBundle | null>()
    repository.getForms.mockReturnValueOnce(oldForms.promise)
    learning.loadGrowth.mockReturnValueOnce(oldGrowth.promise)
    bundleRepository.loadBundle.mockImplementation(async url => url.includes('/v1.json') ? oldArt.promise : currentArt.promise)
    await api.load()
    await settle()
    expect(api.formsLoadingId.value).toBe('alpha')
    setVersion('v2')
    account.currentAccount.value = { id: 'second' }
    await settle()
    expect(api.stageBundle.value).toBeNull()
    expect(api.balance.value).toBeNull()
    await api.load()
    await settle()
    expect(api.bundlesLoading.value).toBe(true)
    oldArt.resolve(bundle('alpha', 'base', 'v1'))
    oldForms.resolve({ ...details(), selectedFormId: 'advanced' })
    growth.value = { pointsBalance: 999 }
    oldGrowth.resolve({ pointsBalance: 999 })
    await settle()
    expect(api.stageBundle.value).toBeNull()
    expect(api.bundleLoadingIds.value.has('alpha')).toBe(true)
    expect(api.formsLoadingId.value).toBe('alpha')
    expect(api.balance.value).toBe(20)
    expect(api.error.value).toBe('')
    expect(api.formsError.value).toBe('')
    currentArt.resolve(bundle('alpha', 'base', 'v2'))
    await settle()
    expect(api.stageBundle.value).toMatchObject({ form: 'base', version: 'v2' })
    expect(api.bundlesLoading.value).toBe(false)
    expect(api.formsLoadingId.value).toBeNull()
  })

  it('ignores an old-account preview after a new account has shown its current art', async () => {
    const { api, account, buddies, bundleRepository, setVersion } = await setup()
    await api.loadBundles(['alpha'])
    const oldPreview = deferred<BuddyBundle | null>()
    bundleRepository.loadBundle.mockImplementation(async (url, version) => url.includes('/advanced/v1.json') ? oldPreview.promise : bundle('alpha', 'base', version))
    await buddies.loadForms('alpha')
    await settle()
    api.showForm(1)
    await settle()
    expect(api.previewLoading.value).toBe(true)
    setVersion('v2')
    account.currentAccount.value = { id: 'second' }
    await settle()
    await api.load()
    await settle()
    const confirmed = api.stageBundle.value
    expect(confirmed).toMatchObject({ form: 'base', version: 'v2' })
    oldPreview.resolve(bundle('alpha', 'advanced', 'v1'))
    await settle()
    expect(api.stageBundle.value).toBe(confirmed)
    expect(api.previewBundles.value).not.toHaveProperty('alpha:advanced:v1')
    expect(api.previewLoading.value).toBe(false)
  })
})
