#!/usr/bin/env node
// Static layout, spacing, sizing, type, colour and radius belong in UnoCSS utilities.
// Scoped CSS keeps what utilities cannot express reliably: keyframes, motion,
// pseudo-elements, state and structural selectors, :deep(), @supports,
// reduced-motion blocks, platform-conditional blocks and WebKit or 3D compatibility.
// A rule that must stay scoped for another reason carries a `/* scoped: <reason> */` comment.
// Violations that predate this check are frozen in scripts/scoped-style-baseline.json;
// only new ones fail, and entries that disappear must be pruned with --prune.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const UTILITY_PROPERTIES = new Set([
  'align-content',
  'align-items',
  'align-self',
  'background',
  'background-color',
  'border',
  'border-color',
  'border-style',
  'border-width',
  'bottom',
  'box-sizing',
  'color',
  'column-gap',
  'display',
  'flex',
  'flex-basis',
  'flex-direction',
  'flex-grow',
  'flex-shrink',
  'flex-wrap',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'gap',
  'height',
  'inset',
  'justify-content',
  'justify-self',
  'left',
  'letter-spacing',
  'line-height',
  'max-height',
  'max-width',
  'min-height',
  'min-width',
  'order',
  'overflow',
  'overflow-x',
  'overflow-y',
  'position',
  'right',
  'row-gap',
  'text-align',
  'text-overflow',
  'top',
  'white-space',
  'width',
  'word-break',
  'z-index',
])

const UTILITY_PROPERTY_PATTERNS = [
  /^padding(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?$/,
  /^margin(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?$/,
  /^border-(?:top|right|bottom|left)(?:-(?:color|style|width))?$/,
  /^border(?:-(?:top|bottom)-(?:left|right))?-radius$/,
]

const EXEMPTION = /^\s*scoped:\s*\S/
const CLASS_ONLY_SELECTOR = /^(?:\.[\w-]+)+$/

export function isUtilityProperty(property) {
  const name = property.trim().toLowerCase()
  return UTILITY_PROPERTIES.has(name) || UTILITY_PROPERTY_PATTERNS.some(pattern => pattern.test(name))
}

/** A selector needs scoped CSS unless every part is a plain class compound such as `.card` or `.card.card--open`. */
export function isUtilitySelector(selector) {
  return splitOutside(selector, ',').some(part => CLASS_ONLY_SELECTOR.test(part.trim()))
}

function isExemptAtRule(prelude) {
  const name = prelude.match(/^@([\w-]+)/)?.[1]?.toLowerCase()
  if (name === 'supports')
    return true
  return name === 'media' && /prefers-reduced-motion/i.test(prelude)
}

function isKeyframes(prelude) {
  return /^@(?:-webkit-)?keyframes\b/i.test(prelude)
}

function splitOutside(text, separator) {
  const parts = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (quote) {
      if (char === '\\')
        index++
      else if (char === quote)
        quote = ''
      continue
    }
    if (char === '"' || char === '\'') {
      quote = char
    }
    else if (char === '(' || char === '[') {
      depth++
    }
    else if (char === ')' || char === ']') {
      depth--
    }
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function normalize(text) {
  return text.replace(/\s+/g, ' ').trim()
}

/** Index after the matching `}` for the `{` at `opening`, skipping strings and comments. */
function blockEnd(css, opening) {
  let depth = 0
  let quote = ''
  for (let index = opening; index < css.length; index++) {
    const char = css[index]
    if (quote) {
      if (char === '\\')
        index++
      else if (char === quote)
        quote = ''
      continue
    }
    if (char === '/' && css[index + 1] === '*') {
      const close = css.indexOf('*/', index + 2)
      index = close === -1 ? css.length : close + 1
      continue
    }
    if (char === '"' || char === '\'')
      quote = char
    else if (char === '{')
      depth++
    else if (char === '}' && --depth === 0)
      return index + 1
  }
  return css.length
}

function comments(text) {
  return [...text.matchAll(/\/\*([\s\S]*?)\*\//g)].map(match => match[1])
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '')
}

function lineAt(css, offset) {
  let line = 1
  for (let index = 0; index < offset; index++) {
    if (css[index] === '\n')
      line++
  }
  return line
}

/**
 * Lists static declarations in one scoped stylesheet that a UnoCSS utility should carry.
 * Each entry names the selector (prefixed by any enclosing at-rule), the property and its line.
 */
export function findScopedStyleViolations(css, { lineOffset = 0 } = {}) {
  const violations = []

  function walk(start, end, context, allowed) {
    let cursor = start
    const platformStack = []
    while (cursor < end) {
      const opening = nextOpening(css, cursor, end)
      const between = css.slice(cursor, opening === -1 ? end : opening)
      // Comments before a rule are either platform directives or the rule exemption.
      const preludeComments = []
      let preludeStart = cursor
      for (const match of between.matchAll(/\/\*([\s\S]*?)\*\/|[;}]/g)) {
        if (match[0] === ';' || match[0] === '}') {
          preludeStart = cursor + match.index + 1
          preludeComments.length = 0
          continue
        }
        const comment = match[1].trim()
        if (comment.startsWith('#if'))
          platformStack.push(comment)
        else if (comment.startsWith('#endif'))
          platformStack.pop()
        else
          preludeComments.push(comment)
      }
      if (opening === -1)
        break
      const prelude = normalize(stripComments(css.slice(preludeStart, opening)))
      const closing = blockEnd(css, opening)
      const body = css.slice(opening + 1, closing - 1)
      const blockAllowed = allowed || platformStack.length > 0

      if (prelude.startsWith('@')) {
        if (!isKeyframes(prelude))
          walk(opening + 1, closing - 1, [...context, prelude], blockAllowed || isExemptAtRule(prelude))
      }
      else if (!blockAllowed && isUtilitySelector(prelude)) {
        const exempt = [...preludeComments, ...comments(body)].some(comment => EXEMPTION.test(comment))
        if (!exempt)
          collect(prelude, body, opening + 1, context)
      }
      cursor = closing
    }
  }

  function collect(selector, body, bodyStart, context) {
    let offset = 0
    for (const declaration of splitOutside(body, ';')) {
      const clean = stripComments(declaration)
      const colon = clean.indexOf(':')
      if (colon !== -1) {
        const property = clean.slice(0, colon).trim().toLowerCase()
        if (!property.startsWith('--') && isUtilityProperty(property)) {
          const leading = declaration.length - declaration.trimStart().length
          violations.push({
            selector: [...context, normalize(selector)].join(' '),
            property,
            line: lineOffset + lineAt(css, bodyStart + offset + leading),
          })
        }
      }
      offset += declaration.length + 1
    }
  }

  walk(0, css.length, [], false)
  return violations
}

function nextOpening(css, from, end) {
  let quote = ''
  for (let index = from; index < end; index++) {
    const char = css[index]
    if (quote) {
      if (char === '\\')
        index++
      else if (char === quote)
        quote = ''
      continue
    }
    if (char === '/' && css[index + 1] === '*') {
      const close = css.indexOf('*/', index + 2)
      index = close === -1 ? end : close + 1
      continue
    }
    if (char === '"' || char === '\'')
      quote = char
    else if (char === '{')
      return index
  }
  return -1
}

/** Every `<style scoped>` block in an SFC, with the file line its CSS starts on. */
export function findScopedStyleBlocks(source) {
  const blocks = []
  for (const match of source.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/g)) {
    if (!/\bscoped\b/.test(match[1]))
      continue
    const cssStart = match.index + match[0].indexOf('>') + 1
    blocks.push({ css: match[2], lineOffset: lineAt(source, cssStart) - 1 })
  }
  return blocks
}

export function findFileViolations(source) {
  return findScopedStyleBlocks(source).flatMap(block => findScopedStyleViolations(block.css, block))
}

/** Groups violations as `{ file: { selector: [property] } }`, sorted for a stable baseline. */
export function toBaseline(violationsByFile) {
  const baseline = {}
  for (const file of Object.keys(violationsByFile).sort()) {
    const selectors = {}
    for (const { selector, property } of violationsByFile[file]) {
      selectors[selector] = [...new Set([...(selectors[selector] ?? []), property])].sort()
    }
    if (Object.keys(selectors).length) {
      baseline[file] = Object.fromEntries(Object.keys(selectors).sort().map(key => [key, selectors[key]]))
    }
  }
  return baseline
}

/** New violations absent from the baseline, and baseline entries no longer present. */
export function compareWithBaseline(violationsByFile, baseline) {
  const current = toBaseline(violationsByFile)
  const added = []
  for (const file of Object.keys(violationsByFile)) {
    for (const violation of violationsByFile[file]) {
      if (!baseline[file]?.[violation.selector]?.includes(violation.property))
        added.push({ file, ...violation })
    }
  }
  const stale = []
  for (const [file, selectors] of Object.entries(baseline)) {
    for (const [selector, properties] of Object.entries(selectors)) {
      for (const property of properties) {
        if (!current[file]?.[selector]?.includes(property))
          stale.push({ file, selector, property })
      }
    }
  }
  return { added, stale }
}

/** Drops stale entries; never adds new ones, so the baseline can only shrink. */
export function pruneBaseline(baseline, stale) {
  const gone = new Set(stale.map(entry => `${entry.file}\0${entry.selector}\0${entry.property}`))
  const pruned = {}
  for (const [file, selectors] of Object.entries(baseline)) {
    const kept = {}
    for (const [selector, properties] of Object.entries(selectors)) {
      const left = properties.filter(property => !gone.has(`${file}\0${selector}\0${property}`))
      if (left.length)
        kept[selector] = left
    }
    if (Object.keys(kept).length)
      pruned[file] = kept
  }
  return pruned
}

function vueFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory())
      return vueFiles(path)
    return entry.name.endsWith('.vue') ? [path] : []
  })
}

export function scanSources(root) {
  const violationsByFile = {}
  for (const path of vueFiles(join(root, 'src')).sort()) {
    const violations = findFileViolations(readFileSync(path, 'utf8'))
    if (violations.length)
      violationsByFile[relative(root, path).split('\\').join('/')] = violations
  }
  return violationsByFile
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const baselinePath = join(root, 'scripts/scoped-style-baseline.json')
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
  const violationsByFile = scanSources(root)
  const { added, stale } = compareWithBaseline(violationsByFile, baseline)

  if (process.argv.includes('--prune') && stale.length) {
    writeFileSync(baselinePath, `${JSON.stringify(pruneBaseline(baseline, stale), null, 2)}\n`)
    console.info(`Pruned ${stale.length} fixed entries from scripts/scoped-style-baseline.json.`)
  }
  else if (stale.length) {
    console.error('Scoped style baseline has entries that no longer exist. Run `pnpm lint:styles --prune` and commit the smaller baseline:')
    for (const entry of stale)
      console.error(`  ${entry.file}  ${entry.selector} { ${entry.property} }`)
  }

  if (added.length) {
    console.error('Static styles in <style scoped> must be UnoCSS utilities in the template.')
    console.error('Keep a rule scoped only for motion, pseudo-elements, state or structural selectors, or add `/* scoped: <reason> */` when utilities cannot express it.')
    for (const entry of added)
      console.error(`  ${entry.file}:${entry.line}  ${entry.selector} { ${entry.property} }`)
  }

  if (added.length || (stale.length && !process.argv.includes('--prune')))
    process.exit(1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main()
