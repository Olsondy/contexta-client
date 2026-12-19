import type { BuddyBundleRepository } from './bundle-repository'
import type { BuddyCatalogItem, BuddyForm, BuddyForms, BuddyRepository, BuddyState } from './repository'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { watch } from 'vue'
import { createHttpRequestClient, HttpRequestError } from '@/api/request'
import { accountRuntimeConfig } from '@/config/account-runtime'
import { createSessionAwareLearningTransport } from '@/services/application-bootstrap'
import { useAccountStore } from '@/stores/account'
import { useBuddyBundleRepository } from './bundle-repository'
import { createFixtureBuddyRepository } from './fixture'
import { createRemoteBuddyRepository } from './repository'

export interface BuddySnapshot {
  catalog: BuddyCatalogItem[]
  state: BuddyState | null
  ready: boolean
  formsByBuddy: Record<string, BuddyForms>
}

/** Plain-language outcome of a failed claim, redemption or switch. */
export function describeBuddyOperationError(cause: unknown): string {
  if (cause instanceof HttpRequestError) {
    if (cause.code === 'INSUFFICIENT_POINTS')
      return '积分还不够，继续完成练习后再来。'
    if (cause.code === 'BUDDY_NOT_AVAILABLE')
      return '这位伙伴暂时无法获得。'
    if (cause.code === 'BUDDY_NOT_OWNED')
      return '请先获得这位伙伴。'
    if (cause.code === 'BUDDY_FORM_LOCKED')
      return '这个形态尚未解锁，提升等级后再来。'
    if (cause.code === 'BUDDY_FORM_NOT_AVAILABLE')
      return '这个形态暂未开放，请选择其他形态。'
    if (cause.kind === 'unauthorized')
      return '登录已失效，请重新登录。'
  }
  return '操作暂时无法完成，请稍后重试。'
}

function emptySnapshot(): BuddySnapshot {
  return { catalog: [], state: null, ready: false, formsByBuddy: {} }
}

export function createBuddyFacade(repository: BuddyRepository, bundles: BuddyBundleRepository) {
  let source = repository
  let snapshot = emptySnapshot()
  let generation = 0
  const formRequests = new Map<string, number>()
  const listeners = new Set<(snapshot: BuddySnapshot) => void>()

  function read(): BuddySnapshot {
    return {
      catalog: snapshot.catalog.map(item => ({ ...item, forms: item.forms.map(form => ({ ...form })) })),
      state: snapshot.state
        ? { currentBuddyId: snapshot.state.currentBuddyId, owned: snapshot.state.owned.map(item => ({ ...item })) }
        : null,
      ready: snapshot.ready,
      formsByBuddy: Object.fromEntries(Object.entries(snapshot.formsByBuddy).map(([id, details]) => [
        id,
        { ...details, forms: details.forms.map(form => ({ ...form })) },
      ])),
    }
  }
  function publish() {
    const value = read()
    listeners.forEach(listener => listener(value))
    return value
  }
  function selectedFormOf(buddyId: string): BuddyForm | null {
    const item = snapshot.catalog.find(entry => entry.id === buddyId)
    if (!item)
      return null
    const owned = snapshot.state?.owned.find(entry => entry.buddyId === buddyId)
    const details = snapshot.formsByBuddy[buddyId]
    if (owned && details) {
      const form = details.forms.find(entry => entry.formId === details.selectedFormId)
      return form?.available && form.assetBundleUrl && form.bundleVersion
        ? { formId: form.formId, name: form.name, assetBundleUrl: form.assetBundleUrl, bundleVersion: form.bundleVersion }
        : null
    }
    const form = owned ? item.forms.find(entry => entry.formId === owned.selectedFormId) : item.forms[0]
    return form ? { ...form } : null
  }
  function adopt(state: BuddyState, version: number) {
    if (version !== generation)
      throw new Error('账户已切换，请重新加载。')
    snapshot = { ...snapshot, state }
    return publish()
  }
  function adoptForms(details: BuddyForms, version: number) {
    if (version !== generation)
      throw new Error('账户已切换，请重新加载。')
    snapshot = {
      ...snapshot,
      formsByBuddy: { ...snapshot.formsByBuddy, [details.buddyId]: details },
      state: snapshot.state
        ? { ...snapshot.state, owned: snapshot.state.owned.map(item => item.buddyId === details.buddyId ? { ...item, selectedFormId: details.selectedFormId } : item) }
        : null,
    }
    return publish()
  }
  const api = {
    getSnapshot: read,
    subscribe(listener: (snapshot: BuddySnapshot) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    replaceRepository(next: BuddyRepository) {
      generation++
      source = next
      snapshot = emptySnapshot()
      publish()
    },
    async load() {
      const version = generation
      const [catalog, state] = await Promise.all([source.listCatalog(), source.getState()])
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      // Preserve confirmed form structure during a same-account catalog refresh. A changed
      // selection or version invalidates it; unchanged players must not unmount and replay.
      const formsByBuddy = Object.fromEntries(Object.entries(snapshot.formsByBuddy).filter(([id]) => {
        const before = snapshot.state?.owned.find(item => item.buddyId === id)
        const after = state.owned.find(item => item.buddyId === id)
        return before && after && before.selectedFormId === after.selectedFormId
          && JSON.stringify(snapshot.catalog.find(item => item.id === id)?.forms) === JSON.stringify(catalog.find(item => item.id === id)?.forms)
      }))
      snapshot = { catalog, state, ready: true, formsByBuddy }
      return publish()
    },
    async claimFree(buddyId?: string) {
      const version = generation
      return adopt(await source.claimFree(buddyId), version)
    },
    async select(buddyId: string) {
      const version = generation
      return adopt(await source.select(buddyId), version)
    },
    async loadForms(buddyId: string) {
      const version = generation
      const request = (formRequests.get(buddyId) ?? 0) + 1
      formRequests.set(buddyId, request)
      const details = await source.getForms(buddyId)
      if (version !== generation)
        throw new Error('账户已切换，请重新加载。')
      return formRequests.get(buddyId) === request ? adoptForms(details, version) : read()
    },
    async selectForm(buddyId: string, formId: string) {
      const version = generation
      formRequests.set(buddyId, (formRequests.get(buddyId) ?? 0) + 1)
      return adoptForms(await source.selectForm(buddyId, formId), version)
    },
    /**
     * Returns the adopted snapshot and the balance the Server confirmed for this redemption. A buddy
     * the account already owns is not an error: the state is reloaded and the balance is null,
     * because nothing was charged and the Server returned none; such a reload grants no medal.
     */
    async redeem(buddyId: string): Promise<{ snapshot: BuddySnapshot, pointsBalance: number | null, badgesGranted: string[] }> {
      const version = generation
      try {
        const redemption = await source.redeem(buddyId)
        return { snapshot: adopt(redemption.state, version), pointsBalance: redemption.pointsBalance, badgesGranted: redemption.badgesGranted }
      }
      catch (cause) {
        if (!(cause instanceof HttpRequestError && cause.code === 'BUDDY_ALREADY_OWNED'))
          throw cause
        if (version !== generation)
          throw new Error('账户已切换，请重新加载。')
        return { snapshot: await api.load(), pointsBalance: null, badgesGranted: [] }
      }
    },
    /**
     * The form the Server says is selected for an owned buddy; a buddy not owned yet shows its
     * first catalog form. Null when the selected form is not in the catalog.
     */
    selectedForm(buddyId: string): BuddyForm | null {
      return selectedFormOf(buddyId)
    },
    async loadBundle(buddyId: string): Promise<BuddyBundle | null> {
      const form = selectedFormOf(buddyId)
      if (!form)
        return null
      const version = generation
      const bundle = await bundles.loadBundle(form.assetBundleUrl, form.bundleVersion)
      if (version !== generation)
        return null
      return bundle?.buddyId === buddyId && bundle.form === form.formId && bundle.version === form.bundleVersion
        ? bundle
        : null
    },
    /**
     * Makes sure the account has a current buddy: when it has none (the first-run choice was
     * skipped), an empty claim lets the Server grant its default buddy. For pages that manage buddies.
     */
    async ensureCurrentBuddy(): Promise<BuddySnapshot> {
      const loaded = await api.load()
      return loaded.state?.currentBuddyId ? loaded : api.claimFree()
    },
    /** Bundle of the current buddy in its selected form; read-only, never claims a buddy. */
    async loadCurrentBundle(): Promise<BuddyBundle | null> {
      const current = snapshot.ready ? read() : await api.load()
      const buddyId = current.state?.currentBuddyId
      return buddyId ? api.loadBundle(buddyId) : null
    },
  }
  return api
}

let singleton: ReturnType<typeof createBuddyFacade> | null = null

export function useBuddyData() {
  if (singleton)
    return singleton
  const account = useAccountStore()
  const fixture = accountRuntimeConfig.backendMode === 'fixture'
  const remoteRepository = fixture
    ? null
    : createRemoteBuddyRepository(createSessionAwareLearningTransport({
        client: createHttpRequestClient({
          baseUrl: accountRuntimeConfig.apiBaseUrl,
          timeoutMs: accountRuntimeConfig.apiTimeoutMs,
        }),
        account,
      }))
  const source = () => {
    if (fixture)
      return createFixtureBuddyRepository()
    if (!remoteRepository)
      throw new Error('伙伴数据源不可用')
    return remoteRepository
  }
  singleton = createBuddyFacade(
    source(),
    useBuddyBundleRepository(),
  )
  watch(() => account.currentAccount.value?.id, () => {
    singleton?.replaceRepository(source())
  }, { flush: 'sync' })
  return singleton
}
