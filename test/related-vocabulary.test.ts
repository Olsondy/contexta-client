import type { RelatedVocabularyItem } from '@/domain/related-vocabulary'
import { describe, expect, it } from 'vitest'
import { groupRelatedVocabulary, relatedVocabularyPreview, splitRelatedTerm } from '@/domain/related-vocabulary'

const items: RelatedVocabularyItem[] = [
  { term: 'abandon a plan', relation: 'collocation', noteZh: '放弃计划' },
  { term: 'desert', relation: 'synonym', noteZh: '离弃' },
  { term: 'abandonment', relation: 'derivative', noteZh: '放弃' },
  { term: 'give up', relation: 'synonym', noteZh: '放弃' },
]

describe('related vocabulary (Client ADR 0036)', () => {
  it('groups by the fixed relation order, keeps item order and drops empty groups', () => {
    expect(groupRelatedVocabulary(items).map(group => [group.label, group.items.map(item => item.term)])).toEqual([
      ['近义词', ['desert', 'give up']],
      ['派生词', ['abandonment']],
      ['常见搭配', ['abandon a plan']],
    ])
    expect(relatedVocabularyPreview(items)).toBe('desert · give up · abandonment · abandon a plan')
    expect(groupRelatedVocabulary([])).toEqual([])
  })

  it('mutes the target word and its inflection only inside collocations', () => {
    expect(splitRelatedTerm({ term: 'Abandoned the attempt', relation: 'collocation', noteZh: '' }, 'abandon'))
      .toEqual({ before: '', base: 'Abandoned', after: ' the attempt' })
    expect(splitRelatedTerm({ term: 'win a prize', relation: 'collocation', noteZh: '' }, 'prize'))
      .toEqual({ before: 'win a ', base: 'prize', after: '' })
    // Not a word start, so nothing is muted.
    expect(splitRelatedTerm({ term: 'surprize me', relation: 'collocation', noteZh: '' }, 'prize').base).toBe('')
    expect(splitRelatedTerm(items[2] as RelatedVocabularyItem, 'abandon')).toEqual({ before: 'abandonment', base: '', after: '' })
  })
})
