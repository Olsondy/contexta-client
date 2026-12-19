export const BADGE_DIALOG_EXIT_MS = 180

export interface BadgeCelebrationSnapshot {
  accountId: string | null
  badges: string[]
  open: boolean
}

/** One account-scoped, best-effort queue. Inputs are explicit confirmed awards, never list diffs. */
export function createBadgeCelebrations() {
  let accountId: string | null = null
  let allowed = false
  let requested = false
  let closing = false
  let queue: string[][] = []
  let catalogIds: readonly string[] = []
  const seen = new Set<string>()
  const listeners = new Set<(snapshot: BadgeCelebrationSnapshot) => void>()
  let waiters: Array<(sameAccount: boolean) => void> = []
  let exitTimer: ReturnType<typeof setTimeout> | undefined

  function snapshot(): BadgeCelebrationSnapshot {
    return { accountId, badges: [...(queue[0] ?? [])], open: allowed && requested && !closing && queue.length > 0 }
  }
  function publish() {
    const value = snapshot()
    listeners.forEach(listener => listener(value))
  }
  function finish(sameAccount: boolean) {
    const waiting = waiters
    waiters = []
    waiting.forEach(resolve => resolve(sameAccount))
  }
  function resolveQueue() {
    queue = queue.map(batch => catalogIds.filter(id => batch.includes(id))).filter(batch => batch.length > 0)
  }
  function enqueue(owner: string, identifiers: readonly string[]) {
    if (!accountId || owner !== accountId)
      return
    // Registration is a silent account entitlement, including after the future catalog expands.
    const badges = [...new Set(identifiers)].filter(id => id !== 'accountWelcome' && !seen.has(id))
    if (!badges.length)
      return
    badges.forEach(id => seen.add(id))
    queue.push(badges)
    publish()
  }

  return {
    getSnapshot: snapshot,
    subscribe(listener: (snapshot: BadgeCelebrationSnapshot) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setAccount(owner: string | null) {
      if (owner === accountId)
        return
      clearTimeout(exitTimer)
      queue = []
      catalogIds = []
      seen.clear()
      requested = false
      closing = false
      accountId = owner
      finish(false)
      publish()
    },
    setPresentationAllowed(value: boolean) {
      if (allowed === value)
        return
      allowed = value
      publish()
    },
    receiveEvent(owner: string, reward: { badgesGranted: readonly string[], replayed: boolean } | null) {
      if (reward && !reward.replayed)
        enqueue(owner, reward.badgesGranted)
    },
    /**
     * Medals granted by a non-learning command (buddy redemption, code redemption, purchase). Those
     * responses already return an empty list on replay; an order re-read repeats its medals, which
     * the account-scoped seen set celebrates only once.
     */
    receiveGrant(owner: string | null, badgesGranted: readonly string[]) {
      if (owner)
        enqueue(owner, badgesGranted)
    },
    presentPending(owner: string, catalog: readonly { id: string }[]): Promise<boolean> {
      if (!accountId || owner !== accountId)
        return Promise.resolve(false)
      // Resolve against refreshed display metadata, preserving Server catalog order.
      // Missing entries are skipped without blocking the learner or inventing display content.
      catalogIds = catalog.map(badge => badge.id)
      resolveQueue()
      if (!queue.length) {
        requested = false
        finish(true)
        publish()
        return Promise.resolve(true)
      }
      requested = true
      const promise = new Promise<boolean>(resolve => waiters.push(resolve))
      publish()
      return promise
    },
    dismiss() {
      if (!snapshot().open)
        return
      closing = true
      publish()
      // Keep content and navigation in place until CtxaDialog has completed its exit.
      exitTimer = setTimeout(() => {
        queue.shift()
        resolveQueue()
        closing = false
        if (!queue.length) {
          requested = false
          finish(true)
        }
        publish()
      }, BADGE_DIALOG_EXIT_MS)
    },
  }
}
