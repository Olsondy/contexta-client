import type { BuddyCatalogItem, BuddyForms, BuddyRepository, BuddyState } from './repository'
import type { RawBuddyManifest } from '@/domain/buddy/manifest'
import streetCoolManifest from '@/static/fixtures/buddies/dalmatian/street-cool/manifest.json'
import timiManifest from '@/static/fixtures/buddies/timi/base/manifest.json'

// Mock data only: Timi's base form and the Dalmatian street-cool form (with eyewear), copied byte
// for byte from the contexta-server offline contract fixtures (docs/api/fixtures/buddy-assets,
// commit e1300d4, versions 131f7e7dbfd6 and b6487b468ee6). Layer files and manifests live in
// src/static/fixtures/buddies/. Used by automated tests and the explicit VITE_MOCK_PROVIDER_ENABLED
// mode; production always loads Server-delivered bundles.

export const FIXTURE_BUDDY_MANIFEST_URL = '/static/fixtures/buddies/timi/base/manifest.json'
export const FIXTURE_BUDDY_MANIFEST: RawBuddyManifest = timiManifest

export const FIXTURE_EYEWEAR_BUDDY_MANIFEST_URL = '/static/fixtures/buddies/dalmatian/street-cool/manifest.json'
export const FIXTURE_EYEWEAR_BUDDY_MANIFEST: RawBuddyManifest = streetCoolManifest

/** Packaged manifests by their packaged URL. */
export const FIXTURE_BUDDY_MANIFESTS: Readonly<Record<string, RawBuddyManifest>> = {
  [FIXTURE_BUDDY_MANIFEST_URL]: FIXTURE_BUDDY_MANIFEST,
  [FIXTURE_EYEWEAR_BUDDY_MANIFEST_URL]: FIXTURE_EYEWEAR_BUDDY_MANIFEST,
}

function copyState(state: BuddyState): BuddyState {
  return { currentBuddyId: state.currentBuddyId, owned: state.owned.map(item => ({ ...item })) }
}

/** A single offline buddy for explicit Mock mode. Production never uses this repository. */
export function createFixtureBuddyRepository(): BuddyRepository {
  const item: BuddyCatalogItem = {
    id: FIXTURE_BUDDY_MANIFEST.buddyId,
    name: 'Timi',
    kind: 'animal',
    acquisition: 'free',
    pricePoints: 0,
    available: true,
    forms: [{
      formId: FIXTURE_BUDDY_MANIFEST.form,
      bundleVersion: FIXTURE_BUDDY_MANIFEST.version,
      assetBundleUrl: FIXTURE_BUDDY_MANIFEST_URL,
    }],
  }
  let state: BuddyState = { currentBuddyId: null, owned: [] }
  function getForms(buddyId: string): BuddyForms {
    const owned = state.owned.find(entry => entry.buddyId === buddyId)
    if (!owned)
      throw new Error('尚未拥有该伙伴')
    return {
      buddyId,
      accountLevel: null,
      selectedFormId: owned.selectedFormId,
      forms: item.forms.map(form => ({ ...form, name: 'Original', requiredLevel: null, unlocked: true, unlockedAt: owned.acquiredAt, available: true })),
    }
  }
  return {
    listCatalog: async () => [{ ...item, forms: item.forms.map(form => ({ ...form })) }],
    getState: async () => copyState(state),
    getForms: async buddyId => getForms(buddyId),
    async selectForm(buddyId, formId) {
      const details = getForms(buddyId)
      if (formId !== details.selectedFormId)
        throw new Error('形态不可用')
      return details
    },
    async claimFree(buddyId) {
      if (buddyId && buddyId !== item.id)
        throw new Error('伙伴不可免费领取')
      if (!state.owned.length)
        state = { currentBuddyId: item.id, owned: [{ buddyId: item.id, acquiredAt: '2026-09-27T00:00:00.000Z', selectedFormId: item.forms[0].formId }] }
      return copyState(state)
    },
    async select(buddyId) {
      if (!state.owned.some(owned => owned.buddyId === buddyId))
        throw new Error('尚未拥有该伙伴')
      state = { ...state, currentBuddyId: buddyId }
      return copyState(state)
    },
    async redeem() {
      throw new Error('当前没有可兑换的伙伴')
    },
  }
}
