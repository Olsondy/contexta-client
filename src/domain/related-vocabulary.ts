/** Related words frozen with the Release (Client ADR 0036, Server ADR 0096). */
export type RelatedVocabularyRelation = 'synonym' | 'antonym' | 'derivative' | 'collocation' | 'confusable'

export interface RelatedVocabularyItem {
  term: string
  relation: RelatedVocabularyRelation
  noteZh: string
}

/** Fixed sheet order and group titles. */
export const relatedVocabularyRelations: ReadonlyArray<{ relation: RelatedVocabularyRelation, label: string }> = [
  { relation: 'synonym', label: '近义词' },
  { relation: 'antonym', label: '反义词' },
  { relation: 'derivative', label: '派生词' },
  { relation: 'collocation', label: '常见搭配' },
  { relation: 'confusable', label: '易混词' },
]

export interface RelatedVocabularyGroup {
  relation: RelatedVocabularyRelation
  label: string
  items: RelatedVocabularyItem[]
}

/** Groups in the fixed relation order; empty groups are left out. */
export function groupRelatedVocabulary(items: readonly RelatedVocabularyItem[]): RelatedVocabularyGroup[] {
  return relatedVocabularyRelations
    .map(({ relation, label }) => ({ relation, label, items: items.filter(item => item.relation === relation) }))
    .filter(group => group.items.length > 0)
}

/** One-line entry preview in the same order as the sheet. */
export function relatedVocabularyPreview(items: readonly RelatedVocabularyItem[]): string {
  return groupRelatedVocabulary(items).flatMap(group => group.items.map(item => item.term)).join(' · ')
}

export interface TermParts {
  before: string
  /** The target word inside a collocation, shown muted; empty when it is not found. */
  base: string
  after: string
}

/**
 * Splits a collocation so the target word (and its inflections, e.g. `abandoned`) can be muted
 * while the new part stays bold. Other relations are returned whole.
 */
export function splitRelatedTerm(item: RelatedVocabularyItem, word: string): TermParts {
  const whole = { before: item.term, base: '', after: '' }
  const target = word.trim().toLowerCase()
  if (item.relation !== 'collocation' || !target)
    return whole
  const lower = item.term.toLowerCase()
  let index = lower.indexOf(target)
  while (index !== -1) {
    const startsWord = index === 0 || !/[a-z]/.test(lower[index - 1] ?? '')
    if (startsWord) {
      let end = index + target.length
      while (end < lower.length && /[a-z]/.test(lower[end] ?? ''))
        end++
      return { before: item.term.slice(0, index), base: item.term.slice(index, end), after: item.term.slice(end) }
    }
    index = lower.indexOf(target, index + 1)
  }
  return whole
}
