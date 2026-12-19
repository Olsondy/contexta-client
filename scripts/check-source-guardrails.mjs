#!/usr/bin/env node
// Source guardrails that ESLint cannot express: component placement, disabled UI kits,
// icon sets, emoji icons, restricted wording, hardcoded URLs, focus outlines and font delivery.
// Every message says what to do instead, so a failing run is its own instruction.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

// Icon classes must name a collection registered in uno.config.ts `presetIcons({ collections })`.
// An unregistered set compiles silently and renders nothing. Install `@iconify-json/<set>` and
// register it there to use a new set; which set suits a given icon is a design call, not a lint.
export function readIconSets(unoConfig) {
  const key = unoConfig.indexOf('collections')
  const start = key < 0 ? -1 : unoConfig.indexOf('{', key)
  if (start < 0)
    return new Set()
  let depth = 0
  let end = start
  for (; end < unoConfig.length; end++) {
    depth += unoConfig[end] === '{' ? 1 : unoConfig[end] === '}' ? -1 : 0
    if (depth === 0)
      break
  }
  const block = unoConfig.slice(start + 1, end)
  return new Set([...block.matchAll(/^\s*['"]?([a-z0-9-]+)['"]?\s*:/gm)].map(match => match[1]))
}

const RESTRICTED_WORDS = [
  { pattern: /真题|TPO/, message: 'Content is unofficial: never claim "真题" or "TPO" or imply official partnership. Use the generic "非官方内容" source labels (ADR 0038).' },
  { pattern: /AI\s*生成/, message: '"AI 生成" is not a product capability or source label. Content comes from reviewed, frozen releases (ADR 0014).' },
]

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}]/u
const ICON_CLASS = /(?:^|[\s'"`])i-([a-z0-9]+)-([a-z0-9-]+)/g
const URL_LITERAL = /['"`]https?:\/\/[^'"`\s]+/
const URL_FREE_DIRS = ['src/pages/', 'src/components/', 'src/domain/']
const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/g
const PLAIN_FOCUS = /:focus(?![\w-])/
const FONT_FACE_BLOCK = /@font-face\s*\{[^}]*\}/g
const CSS_URL = /url\(\s*['"]?([^'")\s]+)/g
export const HOSTED_FONT_BASE = 'https://assets.mycontexta.com/fonts/'
const FONT_FILE = /\.(?:ttf|otf|woff2?)$/i

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

function styleSources(file, source) {
  if (/\.(?:css|scss|wxss)$/.test(file))
    return [{ css: source, offset: 0 }]
  if (!file.endsWith('.vue'))
    return []
  return [...source.matchAll(STYLE_BLOCK)].map(match => ({ css: match[1], offset: match.index + match[0].indexOf(match[1]) }))
}

export function checkFile(file, source, { iconSets = new Set() } = {}) {
  const violations = []
  const add = (index, message) => violations.push({ file, line: lineOf(source, index), message })

  if (file.startsWith('src/components/') && /\.(?:vue|ts)$/.test(file)) {
    if (!file.startsWith('src/components/ctxa/'))
      add(0, 'Product components live in `src/components/ctxa/`; the directory namespace gives them the `Ctxa` prefix. Do not add non-product components.')
    else if (/\/Ctxa[^/]*$/.test(file))
      add(0, 'Drop the `Ctxa` prefix from the file name: `src/components/ctxa/Button.vue` is already registered as `CtxaButton`.')
  }

  if (file.endsWith('.vue')) {
    for (const match of source.matchAll(/<wd-[\w-]+/g))
      add(match.index, `\`${match[0].slice(1)}\`: Wot Design Uni is disabled. Use \`Ctxa*\` components unless the task explicitly asks for \`wd-*\`.`)
  }

  for (const match of source.matchAll(ICON_CLASS)) {
    const [, set, name] = match
    if (!iconSets.has(set))
      add(match.index, `\`i-${set}-${name}\`: icon set \`${set}\` is not registered, so the icon renders nothing. Install \`@iconify-json/${set}\` and add it to \`presetIcons({ collections })\` in uno.config.ts.`)
  }

  const emoji = EMOJI.exec(source)
  if (emoji)
    add(emoji.index, 'Do not use emoji as interface icons or decoration; use an icon class (`i-hugeicons-*`).')

  for (const { pattern, message } of RESTRICTED_WORDS) {
    const match = pattern.exec(source)
    if (match)
      add(match.index, message)
  }

  if (URL_FREE_DIRS.some(dir => file.startsWith(dir))) {
    const match = URL_LITERAL.exec(source)
    if (match)
      add(match.index, 'Do not hardcode hosts in pages, components or domain code. Read base URLs from `src/config` runtime configuration.')
  }

  for (const { css, offset } of styleSources(file, source)) {
    const match = PLAIN_FOCUS.exec(css)
    if (match)
      add(offset + match.index, 'Controls must not draw a focus ring after tap. Keyboard focus styles for H5 use `:focus-visible`, which WeChat ignores.')
    for (const block of css.matchAll(FONT_FACE_BLOCK)) {
      for (const url of block[0].matchAll(CSS_URL)) {
        if (!url[1].startsWith(HOSTED_FONT_BASE))
          add(offset + block.index + url.index, `Font files are not part of this repository. Load @font-face sources from \`${HOSTED_FONT_BASE}\` (DESIGN.md, Delivery).`)
      }
    }
  }

  return violations
}

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory())
      return sourceFiles(path)
    return /\.(?:vue|ts|css|scss|wxss|json)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

export function scanSources(root) {
  const iconSets = readIconSets(readFileSync(join(root, 'uno.config.ts'), 'utf8'))
  return sourceFiles(join(root, 'src'))
    .sort()
    .flatMap(path => checkFile(relative(root, path).split('\\').join('/'), readFileSync(path, 'utf8'), { iconSets }))
}

export function checkTrackedFiles(files) {
  return files
    .filter(file => FONT_FILE.test(file))
    .map(file => ({ file, line: 1, message: `Do not commit font files; fonts are served from \`${HOSTED_FONT_BASE}\` and their masters stay private (DESIGN.md, Delivery).` }))
}

function trackedFiles(root) {
  // Untracked files count too, so a font dropped into the tree fails locally before it is staged.
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const violations = [...scanSources(root), ...checkTrackedFiles(trackedFiles(root))]
  for (const { file, line, message } of violations)
    console.error(`${file}:${line}  ${message}`)
  if (violations.length)
    process.exit(1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main()
