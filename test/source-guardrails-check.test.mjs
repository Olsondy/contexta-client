import { describe, expect, it } from 'vitest'
import { checkFile, checkTrackedFiles, readIconSets } from '../scripts/check-source-guardrails.mjs'

const iconSets = new Set(['hugeicons', 'bi', 'ph'])

function flagged(file, source) {
  return checkFile(file, source, { iconSets }).map(({ line, message }) => `${line}: ${message.slice(0, 40)}`)
}

describe('source guardrails', () => {
  it('keeps product components in src/components/ctxa without a doubled prefix', () => {
    expect(flagged('src/components/Card.vue', '<template />')).toHaveLength(1)
    expect(flagged('src/components/ctxa/CtxaCard.vue', '<template />')).toHaveLength(1)
    expect(flagged('src/components/ctxa/Card.vue', '<template />')).toEqual([])
  })

  it('rejects Wot Design Uni tags', () => {
    expect(flagged('src/pages/a.vue', '<template>\n  <wd-button />\n</template>')).toEqual([
      '2: `wd-button`: Wot Design Uni is disabled.',
    ])
  })

  it('allows any icon set registered in uno.config.ts', () => {
    expect(flagged('src/pages/a.vue', '<view class="i-hugeicons-home-01 i-bi-x i-ph-star" />')).toEqual([])
    expect(flagged('src/pages/a.vue', '<view class="i-carbon-home" />')).toHaveLength(1)
    expect(flagged('src/pages/a.vue', '<view class="ctxa-i-row" />')).toEqual([])
  })

  it('reads registered icon sets from presetIcons collections', () => {
    expect([...readIconSets(`presetIcons({
      collections: {
        bi: () => import('@iconify-json/bi/icons.json'),
        'material-symbols': () => import('@iconify-json/material-symbols/icons.json'),
      },
    })`)]).toEqual(['bi', 'material-symbols'])
  })

  it('rejects emoji', () => {
    expect(flagged('src/pages/a.vue', '<text>完成 🎉</text>')).toHaveLength(1)
  })

  it('rejects official-content and generation claims', () => {
    expect(flagged('src/pages/a.vue', '<text>托福真题</text>')).toHaveLength(1)
    expect(flagged('src/domain/a.ts', `const label = 'TPO 23'`)).toHaveLength(1)
    expect(flagged('src/domain/a.ts', `const label = 'AI 生成'`)).toHaveLength(1)
    expect(flagged('src/domain/a.ts', `const label = '语境练习 · 非官方内容'`)).toEqual([])
  })

  it('rejects hardcoded hosts in pages, components and domain code only', () => {
    expect(flagged('src/pages/a.vue', `const api = 'https://api.example.com/v1'`)).toHaveLength(1)
    expect(flagged('src/domain/a.ts', `fetch(\`http://localhost:3000\`)`)).toHaveLength(1)
    expect(flagged('src/config/runtime.ts', `const api = 'https://api.example.com/v1'`)).toEqual([])
  })

  it('rejects plain :focus styles but allows focus-visible and the :focus prop binding', () => {
    expect(flagged('src/pages/a.vue', '<style scoped>\n.row:focus { outline: 2px solid; }\n</style>')).toEqual([
      '2: Controls must not draw a focus ring afte',
    ])
    expect(flagged('src/styles/a.css', '.row:focus-visible { outline: 2px solid; }')).toEqual([])
    expect(flagged('src/pages/a.vue', '<template><input :focus="open" /></template>')).toEqual([])
  })

  it('loads @font-face sources only from the hosted font origin', () => {
    const face = url => `@font-face {\n  font-family: "Satoshi";\n  src: url("${url}") format("woff2");\n}\n`
    expect(flagged('src/styles/fonts.css', face('https://assets.mycontexta.com/fonts/satoshi-latin-400-normal.woff2'))).toEqual([])
    expect(flagged('src/styles/fonts.css', face('../assets/fonts/satoshi-latin-400-normal.woff2'))).toEqual([
      '3: Font files are not part of this reposito',
    ])
    expect(flagged('src/styles/a.css', '.a { background: url("../static/a.png"); }')).toEqual([])
  })

  it('rejects tracked font files', () => {
    expect(checkTrackedFiles(['src/a.ts', 'src/assets/fonts/a.WOFF2', 'resources/a.ttf']).map(({ file }) => file)).toEqual([
      'src/assets/fonts/a.WOFF2',
      'resources/a.ttf',
    ])
  })
})
