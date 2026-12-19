import type { ServerOperationBody, ServerOperationResponse } from '@/api/generated/server-api'
import type { LearningRemoteTransport } from '@/data/learning'
import { HttpRequestError } from '@/api/request'
import { mapBadgesGranted } from '@/data/learning/remote-dto'

export interface BuddyForm {
  formId: string
  name?: string
  /** Account level that unlocks an advanced form; absent or null for the base form. */
  requiredLevel?: number | null
  bundleVersion: string
  assetBundleUrl: string
}

export interface BuddyFormOption {
  formId: string
  name: string
  requiredLevel: number | null
  unlocked: boolean
  unlockedAt: string | null
  available: boolean
  bundleVersion: string | null
  assetBundleUrl: string | null
}

export interface BuddyForms {
  buddyId: string
  accountLevel: number | null
  selectedFormId: string
  forms: BuddyFormOption[]
}

export interface BuddyCatalogItem {
  id: string
  name: string
  kind: 'animal' | 'food' | 'object'
  acquisition: 'free' | 'redeem'
  pricePoints: number
  available: boolean
  forms: BuddyForm[]
}

export interface BuddyState {
  currentBuddyId: string | null
  owned: Array<{ buddyId: string, acquiredAt: string, selectedFormId: string }>
}

export interface BuddyRedemption {
  state: BuddyState
  /** The account balance after this redemption, as confirmed by the Server. */
  pointsBalance: number
  /** Medals this redemption granted, such as the first paid buddy; empty on a replay. */
  badgesGranted: string[]
}

export interface BuddyRepository {
  listCatalog: () => Promise<BuddyCatalogItem[]>
  getState: () => Promise<BuddyState>
  claimFree: (buddyId?: string) => Promise<BuddyState>
  select: (buddyId: string) => Promise<BuddyState>
  getForms: (buddyId: string) => Promise<BuddyForms>
  selectForm: (buddyId: string, formId: string) => Promise<BuddyForms>
  redeem: (buddyId: string) => Promise<BuddyRedemption>
}

function copyState(state: BuddyState): BuddyState {
  return { currentBuddyId: state.currentBuddyId, owned: state.owned.map(item => ({ ...item })) }
}

function mapForms(response: ServerOperationResponse<'getBuddyForms'>): BuddyForms {
  return {
    buddyId: response.buddyId,
    accountLevel: response.accountLevel,
    selectedFormId: response.selectedFormId,
    forms: response.forms.map(form => ({ ...form })),
  }
}

function defaultId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export function createRemoteBuddyRepository(
  transport: LearningRemoteTransport,
  createId: () => string = defaultId,
): BuddyRepository {
  const key = () => ({ 'Idempotency-Key': createId() })
  // A redemption the Server never answered keeps its key, so retrying it cannot charge twice.
  const unansweredRedemptions = new Map<string, string>()
  return {
    async listCatalog() {
      const response = await transport.request<ServerOperationResponse<'listBuddies'>>({
        method: 'GET',
        path: '/api/v1/buddies',
      })
      return response.items.map(item => ({
        id: item.id,
        name: item.name,
        kind: item.kind,
        acquisition: item.acquisition,
        pricePoints: item.pricePoints,
        available: item.available,
        forms: item.forms.map(form => ({ ...form })),
      }))
    },
    async getState() {
      const response = await transport.request<ServerOperationResponse<'getMyBuddies'>>({
        method: 'GET',
        path: '/api/v1/me/buddies',
      })
      return copyState(response.buddies)
    },
    async claimFree(buddyId) {
      const body: ServerOperationBody<'claimFreeBuddy'> = buddyId ? { buddyId } : {}
      const response = await transport.request<ServerOperationResponse<'claimFreeBuddy'>>({
        method: 'POST',
        path: '/api/v1/me/buddies/claims',
        body,
        headers: key(),
      })
      return copyState(response.buddies)
    },
    async select(buddyId) {
      const body: ServerOperationBody<'selectBuddy'> = { buddyId }
      const response = await transport.request<ServerOperationResponse<'selectBuddy'>>({
        method: 'PUT',
        path: '/api/v1/me/buddies/current',
        body,
        headers: key(),
      })
      return copyState(response.buddies)
    },
    async getForms(buddyId) {
      return mapForms(await transport.request<ServerOperationResponse<'getBuddyForms'>>({
        method: 'GET',
        path: `/api/v1/me/buddies/${encodeURIComponent(buddyId)}/forms`,
      }))
    },
    async selectForm(buddyId, formId) {
      const body: ServerOperationBody<'selectBuddyForm'> = { formId }
      return mapForms(await transport.request<ServerOperationResponse<'selectBuddyForm'>>({
        method: 'PUT',
        path: `/api/v1/me/buddies/${encodeURIComponent(buddyId)}/form`,
        body,
        headers: key(),
      }))
    },
    async redeem(buddyId) {
      const body: ServerOperationBody<'redeemBuddy'> = { buddyId }
      const idempotencyKey = unansweredRedemptions.get(buddyId) ?? createId()
      unansweredRedemptions.set(buddyId, idempotencyKey)
      try {
        const response = await transport.request<ServerOperationResponse<'redeemBuddy'>>({
          method: 'POST',
          path: '/api/v1/me/buddies/redemptions',
          body,
          headers: { 'Idempotency-Key': idempotencyKey },
        })
        unansweredRedemptions.delete(buddyId)
        return { state: copyState(response.buddies), pointsBalance: response.pointsBalance, badgesGranted: mapBadgesGranted(response.badgesGranted) }
      }
      catch (error) {
        // A definite rejection (4xx) ends this redemption; network failures and 5xx may have been
        // applied, so a retry reuses the key and the Server replays instead of charging again.
        const unanswered = error instanceof HttpRequestError
          && (error.kind === 'network' || (error.statusCode ?? 0) >= 500)
        if (!unanswered)
          unansweredRedemptions.delete(buddyId)
        throw error
      }
    },
  }
}
