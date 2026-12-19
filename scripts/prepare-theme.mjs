import { readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { generateDockCrest, generateTabbarIcons } from './prepare-tabbar-icons.mjs'

const root = new URL('../', import.meta.url)

// Only flat custom-property declarations are supported, matching tokens.css.
export function readThemeTokens(css, mode) {
  const tokens = new Map()
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const applies = selectors.split(',').some((selector) => {
      const name = selector.replace(/\/\*[\s\S]*?\*\//g, '').trim()
      return name === 'page' || name === ':root' || name === `.ctxa-theme-${mode}` || name === `:root[data-ctxa-theme='${mode}']`
    })
    if (applies) {
      for (const [, key, value] of body.matchAll(/(--ctxa-[\w-]+):([^;]+);/g))
        tokens.set(key, value.trim())
    }
  }
  function resolve(key, visiting = new Set()) {
    if (!tokens.has(key))
      throw new Error(`Missing theme token: ${key}`)
    if (visiting.has(key))
      throw new Error(`Circular theme token: ${key}`)
    const next = new Set(visiting).add(key)
    return tokens.get(key).replace(/var\((--ctxa-[\w-]+)\)/g, (_, alias) => resolve(alias, next))
  }
  return key => resolve(`--ctxa-${key}`)
}

export function prepareTheme({ check = false } = {}) {
  const css = readFileSync(new URL('src/styles/tokens.css', root), 'utf8')
  const themes = {}
  const nativeRules = ['/* Generated from src/styles/tokens.css. Run pnpm theme:prepare. */']
  for (const mode of ['light', 'dark']) {
    const token = readThemeTokens(css, mode)
    generateDockCrest(mode, token('surface'), { check })
    const background = token('canvas')
    themes[mode] = {
      bgColor: background,
      bgColorBottom: background,
      bgColorTop: background,
      bgTxtStyle: mode === 'light' ? 'dark' : 'light',
      navBgColor: background,
      navTxtStyle: mode === 'light' ? 'black' : 'white',
      inkColor: token('ink'),
      inkSecondaryColor: token('ink-secondary'),
      lineColor: token('line'),
      accentColor: token('accent'),
      accentStrongColor: token('accent-strong'),
      tabBgColor: background,
      tabBorderStyle: mode === 'light' ? 'black' : 'white',
      tabFontColor: token('primary-nav-ink-muted'),
      tabLearnIcon: `static/tabbar/biceps-flexed-${mode}.png`,
      tabLearnSelectedIcon: `static/tabbar/biceps-flexed-fill-${mode}.png`,
      tabProfileIcon: `static/tabbar/user-${mode}.png`,
      tabProfileSelectedIcon: `static/tabbar/user-fill-${mode}.png`,
      tabSavedIcon: `static/tabbar/heart-${mode}.png`,
      tabSavedSelectedIcon: `static/tabbar/heart-fill-${mode}.png`,
      tabSelectedColor: token('primary-nav-active'),
      tabTodayIcon: `static/tabbar/target-${mode}.png`,
      tabTodaySelectedIcon: `static/tabbar/target-fill-${mode}.png`,
    }
    themes[mode] = Object.fromEntries(Object.entries(themes[mode]).sort(([a], [b]) => a.localeCompare(b)))
    const selector = mode === 'light' ? '.ctxa-tab-bar' : '.ctxa-tab-bar--dark'
    const backdropSelector = mode === 'light' ? '.ctxa-tab-backdrop' : '.ctxa-tab-backdrop--dark'
    // Four blur layers (1/2/4/8px) step up towards the bottom like iOS; the tint is a plain gradient,
    // so it still fades the content where backdrop-filter is missing.
    nativeRules.push(`${backdropSelector} {\n  height: calc(${token('primary-nav-fade-height')} + env(safe-area-inset-bottom));\n}\n\n${backdropSelector} .ctxa-tab-backdrop__tint {\n  background: linear-gradient(180deg, transparent 0%, ${token('header-surface')} 55%);\n}\n\n${backdropSelector}.ctxa-tab-backdrop--sheet .ctxa-tab-backdrop__tint {\n  background: linear-gradient(180deg, transparent 0%, ${token('sheet-veil')} 55%);\n}`)
    nativeRules.push(`${selector} {\n  background: ${token('surface')};\n  color: ${themes[mode].tabFontColor};\n  box-shadow: ${token('shadow-primary-nav')};\n}\n\n${selector} .ctxa-tab-bar__item--selected {\n  color: ${themes[mode].tabSelectedColor};\n}\n\n${selector} .ctxa-tab-bar__dot {\n  background: ${themes[mode].tabSelectedColor};\n}\n\n${selector} .ctxa-tab-bar__resume {\n  background: ${token('surface-accent')};\n}\n\n${selector} .ctxa-tab-bar__badge {\n  background: ${token('action')};\n  color: ${token('on-action')};\n}`)
  }
  const token = readThemeTokens(css, 'dark')
  const sassRoles = {
    'color-primary': 'action',
    'color-success': 'positive',
    'color-warning': 'favourite',
    'color-error': 'negative',
    'text-color': 'ink',
    'text-color-inverse': 'on-action',
    'text-color-grey': 'ink-tertiary',
    'text-color-placeholder': 'ink-tertiary',
    'text-color-disable': 'ink-tertiary',
    'bg-color': 'surface',
    'bg-color-grey': 'canvas',
    'bg-color-hover': 'surface-muted',
    'bg-color-mask': 'scrim',
    'border-color': 'line',
    'color-title': 'ink',
    'color-subtitle': 'ink-secondary',
    'color-paragraph': 'ink',
  }
  const generatedSass = `/* theme:start — generated from tokens.css; do not edit */\n${Object.entries(sassRoles).map(([name, role]) => `$uni-${name}: ${token(role)};`).join('\n')}\n/* theme:end */`
  const sassUrl = new URL('src/uni.scss', root)
  const sass = readFileSync(sassUrl, 'utf8')
  if (!sass.includes('/* theme:start'))
    throw new Error('Missing generated theme section in src/uni.scss')
  // Native WeChat require loads JS modules, while Vue imports the canonical JSON.
  const navigation = JSON.parse(readFileSync(new URL('src/custom-tab-bar/navigation.json', root), 'utf8'))
  const navigationLiteral = JSON.stringify(navigation).replace(/\\/g, '\\\\').replace(/'/g, '\\\'')
  const artifacts = [
    [new URL('src/custom-tab-bar/navigation.generated.js', root), `/* global module */\n// Generated from navigation.json. Run pnpm theme:prepare.\nmodule.exports = JSON.parse('${navigationLiteral}')\n`],
    [new URL('src/theme.json', root), `${JSON.stringify(themes, null, 2)}\n`],
    [new URL('src/styles/page-canvas.generated.css', root), `/* Generated from src/styles/tokens.css. Run pnpm theme:prepare. */\npage {\n  background-color: ${themes.light.bgColor};\n}\n\n@media (prefers-color-scheme: dark) {\n  page {\n    background-color: ${themes.dark.bgColor};\n  }\n}\n`],
    [new URL('src/custom-tab-bar/theme.generated.wxss', root), `${nativeRules.join('\n\n')}\n`],
    [sassUrl, sass.replace(/\/\* theme:start[\s\S]*?\/\* theme:end \*\//, generatedSass)],
  ]
  for (const [path, contents] of artifacts) {
    let current
    try {
      current = readFileSync(path, 'utf8')
    }
    catch { /* A new generated file has no previous contents. */ }
    if (contents === current)
      continue
    if (check)
      throw new Error(`Stale theme artifact: ${fileURLToPath(path)}. Run pnpm theme:prepare.`)
    writeFileSync(path, contents)
  }
  generateTabbarIcons(themes, { check })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prepareTheme({ check: process.argv.includes('--check') })
  console.log('Theme colors, page canvas, native navigation styles and 16 icons are synchronized with tokens.css.')
}
