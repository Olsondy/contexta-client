import type { BuddyForms } from '@/data/buddy/repository'
import type { LearningRemoteRequest } from '@/data/learning'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HttpRequestError } from '@/api/request'
import { createBuddyFacade } from '@/data/buddy/facade'
import { createFixtureBuddyRepository } from '@/data/buddy/fixture'
import { createRemoteBuddyRepository } from '@/data/buddy/repository'
import { buddyFormAction, buddyFormHint, buddyFormStatus, buddyStageTitle, canSelectBuddyForm, catalogFormOptions } from '@/domain/buddy/forms'

const fixtures = JSON.parse(readFileSync('contracts/server/fixtures.v1.json', 'utf8')).fixtures as Array<{ name: string, body: BuddyForms }>
const advanced = fixtures.find(item => item.name === 'getBuddyForms-with-advanced-forms')!.body

function harness() {
  const calls: LearningRemoteRequest[] = []
  let failure = false
  let resolveRead: ((value: BuddyForms) => void) | undefined
  let delayRead = false
  const repository = createRemoteBuddyRepository({
    async request<T>(request: LearningRemoteRequest): Promise<T> {
      calls.push(request)
      if (request.path === '/api/v1/buddies')
        return { items: [{ id: advanced.buddyId, name: '斑点狗', kind: 'animal', acquisition: 'redeem', pricePoints: 60, available: true, forms: [] }] } as T
      if (request.path === '/api/v1/me/buddies') {
        return { buddies: { currentBuddyId: advanced.buddyId, owned: [{ buddyId: advanced.buddyId, acquiredAt: '2026-01-01', selectedFormId: 'base' }] } } as T
      }
      if (request.method === 'PUT') {
        if (failure)
          throw new HttpRequestError({ kind: 'server', statusCode: 409, code: 'BUDDY_FORM_LOCKED', message: 'locked' })
        return { ...advanced, selectedFormId: (request.body as { formId: string }).formId } as T
      }
      if (delayRead)
        return new Promise<BuddyForms>(resolve => resolveRead = resolve) as Promise<T>
      return advanced as T
    },
  }, () => 'form-key')
  const facade = createBuddyFacade(repository, {
    async loadBundle(url, version) {
      const form = advanced.forms.find(item => item.assetBundleUrl === url)!
      return { buddyId: advanced.buddyId, form: form.formId, version } as BuddyBundle
    },
  })
  return {
    facade,
    calls,
    fail: () => failure = true,
    delay: () => delayRead = true,
    resolve: () => resolveRead?.(advanced),
  }
}

describe('buddy form selection', () => {
  it('maps the locked advanced fixture and selects with the formal route and idempotency header', async () => {
    const { facade, calls } = harness()
    await facade.load()
    await facade.loadForms(advanced.buddyId)
    expect(facade.getSnapshot().formsByBuddy[advanced.buddyId]).toMatchObject({ accountLevel: 20, forms: advanced.forms })
    const next = advanced.forms.find(form => form.unlocked && form.formId !== advanced.selectedFormId)!
    await facade.selectForm(advanced.buddyId, next.formId)
    expect(calls.slice(-2)).toEqual([
      { method: 'GET', path: `/api/v1/me/buddies/${advanced.buddyId}/forms` },
      { method: 'PUT', path: `/api/v1/me/buddies/${advanced.buddyId}/form`, body: { formId: next.formId }, headers: { 'Idempotency-Key': 'form-key' } },
    ])
    expect(facade.getSnapshot().state?.owned[0].selectedFormId).toBe(next.formId)
    await expect(facade.loadCurrentBundle()).resolves.toMatchObject({ form: next.formId })
  })

  it('retains the confirmed form after a rejected switch', async () => {
    const { facade, fail } = harness()
    await facade.load()
    await facade.loadForms(advanced.buddyId)
    fail()
    await expect(facade.selectForm(advanced.buddyId, 'locked')).rejects.toMatchObject({ code: 'BUDDY_FORM_LOCKED' })
    expect(facade.getSnapshot().formsByBuddy[advanced.buddyId].selectedFormId).toBe(advanced.selectedFormId)
  })

  it('does not let an older read undo a successful switch', async () => {
    const { facade, delay, resolve } = harness()
    await facade.load()
    delay()
    const pending = facade.loadForms(advanced.buddyId)
    await facade.selectForm(advanced.buddyId, 'base')
    resolve()
    await pending
    expect(facade.getSnapshot().state?.owned[0].selectedFormId).toBe('base')
  })

  it('rejects form results from an account that has been replaced', async () => {
    const { facade, delay, resolve } = harness()
    await facade.load()
    delay()
    const pending = facade.loadForms(advanced.buddyId)
    facade.replaceRepository(createFixtureBuddyRepository())
    resolve()
    await expect(pending).rejects.toThrow('账户已切换')
    expect(facade.getSnapshot().formsByBuddy).toEqual({})
  })

  it('shows the actual level requirement and never enables a locked or missing asset', () => {
    const locked = advanced.forms.find(form => !form.unlocked)!
    expect(buddyFormStatus(locked, advanced.selectedFormId)).toBe(`等级 ${locked.requiredLevel} 解锁`)
    expect(canSelectBuddyForm(locked, advanced.selectedFormId)).toBe(false)
    const usable = { ...advanced.forms[0], unlocked: true }
    expect(canSelectBuddyForm(usable, 'another')).toBe(true)
    expect(canSelectBuddyForm({ ...usable, available: false }, 'another')).toBe(false)
    expect(canSelectBuddyForm({ ...usable, assetBundleUrl: null }, 'another')).toBe(false)
    expect(canSelectBuddyForm(usable, usable.formId)).toBe(false)
  })

  it('uses one action for an unlocked preview and preserves locked and current states', () => {
    const base = advanced.forms.find(form => form.formId === 'base')!
    const locked = advanced.forms.find(form => !form.unlocked)!
    expect(buddyFormAction(base, 'street-cool', true)).toMatchObject({ kind: 'set-form-buddy', label: '设为当前伙伴', disabled: false })
    expect(buddyFormAction(base, 'base', false)).toMatchObject({ kind: 'set-form-buddy', disabled: false })
    expect(buddyFormAction(base, 'base', true)).toMatchObject({ kind: 'current', disabled: true })
    expect(buddyFormAction(locked, 'base', true)).toMatchObject({ kind: 'locked', label: `等级 ${locked.requiredLevel} 解锁`, disabled: true })
    expect(buddyFormAction({ ...base, assetBundleUrl: null }, 'street-cool', false)).toMatchObject({ kind: 'unavailable', disabled: true })
  })

  it('states the level gap for owned buddies and asks for the base form otherwise', () => {
    const locked = { ...advanced.forms.find(form => !form.unlocked)!, requiredLevel: 10 }
    const base = { ...advanced.forms.find(form => form.formId === 'base')!, unlocked: false }
    expect(buddyFormHint(locked, true, 6)).toBe('当前等级 6，还差 4 级')
    expect(buddyFormHint(locked, true, null)).toBe('')
    expect(buddyFormHint(locked, true, 10)).toBe('')
    expect(buddyFormHint({ ...locked, requiredLevel: null }, true, 6)).toBe('')
    expect(buddyFormHint({ ...locked, unlocked: true }, true, 6)).toBe('')
    expect(buddyFormHint(locked, false, null)).toBe('需拥有基础形态')
    expect(buddyFormHint(base, false, null)).toBe('')
  })

  it('previews catalog forms of an unowned buddy as locked by level, never spending points', () => {
    const item = { id: 'dalmatian', name: 'Pip', kind: 'animal' as const, acquisition: 'redeem' as const, pricePoints: 60, available: true, forms: [
      { formId: 'base', name: 'Original', bundleVersion: 'v1', assetBundleUrl: 'https://assets.example/base' },
      { formId: 'detective', name: 'Sleuth', requiredLevel: 10, bundleVersion: 'v1', assetBundleUrl: 'https://assets.example/detective' },
    ] }
    const [base, detective] = catalogFormOptions(item)
    expect(base).toMatchObject({ formId: 'base', requiredLevel: null, unlocked: false })
    expect(buddyFormAction(detective, 'base', false)).toEqual({ kind: 'locked', label: '等级 10 解锁', disabled: true })
    expect(buddyFormHint(detective, false, null)).toBe('需拥有基础形态')
  })

  it('titles the base form with the buddy name alone and suffixes advanced forms', () => {
    expect(buddyStageTitle('Pip', 'base', 'Original')).toBe('Pip')
    expect(buddyStageTitle('Pip', undefined, '基础形态')).toBe('Pip')
    expect(buddyStageTitle('Pip', 'detective', 'Sleuth')).toBe('Pip·Sleuth')
  })
})
