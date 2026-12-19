import { describe, expect, it } from 'vitest'
import {
  compareWithBaseline,
  findFileViolations,
  findScopedStyleViolations,
  pruneBaseline,
  toBaseline,
} from '../scripts/check-scoped-styles.mjs'

function flagged(css) {
  return findScopedStyleViolations(css).map(({ selector, property }) => `${selector} { ${property} }`)
}

describe('scoped style classifier', () => {
  it('flags static layout, type, colour and radius on plain class rules', () => {
    expect(flagged(`
      .card { padding: 12px 16px; color: var(--ctxa-ink); border-radius: 8px; transition: opacity 180ms ease; }
      .card.card--open { font-size: 16px; margin-top: 4px; }
    `)).toEqual([
      '.card { padding }',
      '.card { color }',
      '.card { border-radius }',
      '.card.card--open { font-size }',
      '.card.card--open { margin-top }',
    ])
  })

  it('allows motion, transforms, custom properties and compatibility declarations', () => {
    expect(flagged(`
      .bar { transform: translateX(-50%); will-change: transform; --dock-top: 72px; }
      .bar { -webkit-backdrop-filter: blur(8px); backface-visibility: hidden; animation: fade 1s both; }
    `)).toEqual([])
  })

  it('allows pseudo-elements, state and structural selectors and :deep()', () => {
    expect(flagged(`
      .surface::before { position: absolute; width: 100%; background: red; }
      .back:active { color: red; }
      .row:last-child { padding-bottom: 0; }
      .row + .row { margin-top: 8px; }
      .progress > view { width: 100%; }
      .preview .gain { right: 0; }
      :deep(.inner) { padding: 4px; }
      .item[data-state='on'] { color: red; }
    `)).toEqual([])
  })

  it('flags a selector list when any part is a plain class', () => {
    expect(flagged('.chip, .chip:active { gap: 4px; }')).toEqual(['.chip, .chip:active { gap }'])
  })

  it('skips keyframes, @supports, reduced-motion media and platform blocks but checks other media', () => {
    expect(flagged(`
      @keyframes rise { from { margin-top: 4px; } to { margin-top: 0; } }
      @supports (mask-image: none) { .surface { background: var(--surface); } }
      @media (prefers-reduced-motion: reduce) { .gain { display: none; } }
      /* #ifdef H5 */
      .stage { max-width: 480px; }
      /* #endif */
      @media (min-width: 481px) { .stage { padding: 24px; } }
    `)).toEqual(['@media (min-width: 481px) .stage { padding }'])
  })

  it('honours a scoped exemption comment before or inside the rule', () => {
    expect(flagged(`
      /* scoped: an arbitrary font-family utility beside an inline font size breaks the H5 build */
      .word { font-family: var(--ctxa-font-word); }
      .probe {
        /* scoped: measured by a selector query */
        width: 0;
      }
      /* The word font stays here. */
      .label { font-family: var(--ctxa-font-word); }
    `)).toEqual(['.label { font-family }'])
  })

  it('reads only scoped style blocks and reports file lines', () => {
    const source = [
      '<template><view /></template>',
      '<style>',
      '.global { padding: 0; }',
      '</style>',
      '<style scoped>',
      '.local {',
      '  padding: 4px;',
      '}',
      '</style>',
    ].join('\n')
    expect(findFileViolations(source)).toEqual([{ selector: '.local', property: 'padding', line: 7 }])
  })
})

describe('scoped style baseline', () => {
  const violations = {
    'src/a.vue': [
      { selector: '.a', property: 'padding', line: 1 },
      { selector: '.a', property: 'color', line: 2 },
    ],
  }

  it('passes frozen violations and fails new ones', () => {
    const baseline = { 'src/a.vue': { '.a': ['padding'] } }
    const { added, stale } = compareWithBaseline(violations, baseline)
    expect(added).toEqual([{ file: 'src/a.vue', selector: '.a', property: 'color', line: 2 }])
    expect(stale).toEqual([])
  })

  it('reports fixed entries as stale and prunes them without adding new ones', () => {
    const baseline = { 'src/a.vue': { '.a': ['color', 'padding'] }, 'src/b.vue': { '.b': ['gap'] } }
    const { added, stale } = compareWithBaseline({ 'src/a.vue': [violations['src/a.vue'][0]] }, baseline)
    expect(added).toEqual([])
    expect(stale).toEqual([
      { file: 'src/a.vue', selector: '.a', property: 'color' },
      { file: 'src/b.vue', selector: '.b', property: 'gap' },
    ])
    expect(pruneBaseline(baseline, stale)).toEqual({ 'src/a.vue': { '.a': ['padding'] } })
  })

  it('groups violations into a sorted baseline', () => {
    expect(toBaseline(violations)).toEqual({ 'src/a.vue': { '.a': ['color', 'padding'] } })
  })
})
