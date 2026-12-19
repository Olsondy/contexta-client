import type { BuddyCatalogItem, BuddyFormOption } from '@/data/buddy/repository'

/** Fallback name when an older catalog does not include a display name. */
export function buddyFormLabel(formId: string | null | undefined): string {
  return !formId || formId === 'base' ? '基础形态' : '进阶形态'
}

/** The base form carries the buddy's own name; only advanced forms add a form suffix. */
export function buddyStageTitle(buddyName: string, formId: string | null | undefined, formName: string): string {
  return !formId || formId === 'base' ? buddyName : `${buddyName}·${formName}`
}

export function buddyFormStatus(form: BuddyFormOption, selectedFormId: string): string {
  if (form.formId === selectedFormId)
    return '使用中'
  if (!form.available || !form.assetBundleUrl || !form.bundleVersion)
    return '暂未开放'
  if (!form.unlocked)
    return form.requiredLevel === null ? '尚未解锁' : `等级 ${form.requiredLevel} 解锁`
  return '可切换'
}

export function canSelectBuddyForm(form: BuddyFormOption, selectedFormId: string): boolean {
  return form.formId !== selectedFormId && form.unlocked && form.available && !!form.assetBundleUrl && !!form.bundleVersion
}

/**
 * Preview-only forms of a buddy the learner does not own yet, from the catalog.
 * Nothing is unlocked: advanced forms unlock by level only after the buddy is owned.
 */
export function catalogFormOptions(item: BuddyCatalogItem): BuddyFormOption[] {
  return item.forms.map(form => ({
    formId: form.formId,
    name: form.name ?? buddyFormLabel(form.formId),
    requiredLevel: form.requiredLevel ?? null,
    unlocked: false,
    unlockedAt: null,
    available: item.available,
    bundleVersion: form.bundleVersion,
    assetBundleUrl: form.assetBundleUrl,
  }))
}

/** The line above the stage button; empty unless it adds what the button does not say. */
export function buddyFormHint(form: BuddyFormOption, owned: boolean, accountLevel: number | null): string {
  if (form.unlocked || form.formId === 'base')
    return ''
  if (!owned)
    return '需拥有基础形态'
  if (form.requiredLevel === null || accountLevel === null || accountLevel >= form.requiredLevel)
    return ''
  return `当前等级 ${accountLevel}，还差 ${form.requiredLevel - accountLevel} 级`
}

/** The stage keeps one action for both the previewed form and the current buddy. */
export function buddyFormAction(form: BuddyFormOption, selectedFormId: string, isCurrentBuddy: boolean) {
  if (!form.available || !form.assetBundleUrl || !form.bundleVersion)
    return { kind: 'unavailable' as const, label: '暂未开放', disabled: true }
  if (!form.unlocked)
    return { kind: 'locked' as const, label: form.requiredLevel === null ? '尚未解锁' : `等级 ${form.requiredLevel} 解锁`, disabled: true }
  if (form.formId === selectedFormId && isCurrentBuddy)
    return { kind: 'current' as const, label: '当前伙伴', disabled: true }
  return { kind: 'set-form-buddy' as const, label: '设为当前伙伴', disabled: false }
}
