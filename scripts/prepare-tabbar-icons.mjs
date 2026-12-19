import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const require = createRequire(import.meta.url)
const collection = require('@iconify-json/ph/icons.json')
// Pinned from https://api.iconify.design/hugeicons/biceps-flexed.svg.
// The installed Hugeicons collection predates this icon; builds stay offline.
const bicepsSvg = readFileSync(new URL('../resources/icons/biceps-flexed.svg', import.meta.url), 'utf8')
// Hugeicons has no solid biceps; this one fills the same outline and keeps the crease as a cut.
const bicepsFillSvg = readFileSync(new URL('../resources/icons/biceps-flexed-fill.svg', import.meta.url), 'utf8')

const destination = new URL('../src/static/tabbar/', import.meta.url)

export function generateDockCrest(mode, color, { check = false } = {}) {
  // Horizontal tangents join the crest to the straight dock edge without corners.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="336" height="45" viewBox="0 0 112 15"><path fill="${color}" d="M0 14 C20 14 24 0 56 0 C88 0 92 14 112 14 V15 H0 Z"/></svg>`
  const png = new Resvg(svg).render().asPng()
  const path = new URL(`dock-crest-${mode}.png`, destination)
  let current
  try {
    current = readFileSync(path)
  }
  catch { /* A new contour has no previous contents. */ }
  if (current?.equals(png))
    return
  if (check)
    throw new Error(`Stale dock contour: ${mode}. Run pnpm theme:prepare.`)
  mkdirSync(destination, { recursive: true })
  writeFileSync(path, png)
}

export function generateTabbarIcons(themes, { check = false } = {}) {
  if (!check)
    mkdirSync(destination, { recursive: true })

  for (const [mode, theme] of Object.entries(themes)) {
    for (const name of ['heart', 'biceps-flexed', 'target', 'user']) {
      for (const selected of [false, true]) {
        const key = `${name}${selected ? '-fill' : ''}`
        const icon = collection.icons[key]
        const color = selected ? theme.tabSelectedColor : theme.tabFontColor
        const svg = name === 'biceps-flexed'
          ? (selected ? bicepsFillSvg : bicepsSvg).replace('width="1em"', 'width="81"').replace('height="1em"', 'height="81"').replaceAll('currentColor', color)
          : `<svg xmlns="http://www.w3.org/2000/svg" width="81" height="81" viewBox="0 0 ${icon.width ?? collection.width} ${icon.height ?? collection.height}" color="${color}">${icon.body}</svg>`
        const path = new URL(`${key}-${mode}.png`, destination)
        const png = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()
        let current
        try {
          current = readFileSync(path)
        }
        catch { /* A new icon has no previous contents. */ }
        if (!current?.equals(png)) {
          if (check)
            throw new Error(`Stale navigation icon: ${key}-${mode}.png. Run pnpm theme:prepare.`)
          writeFileSync(path, png)
        }
      }
    }
    // The centre button (Client ADR 0042): progress drawer, and close while it is open.
    for (const name of ['clock-counter-clockwise', 'x']) {
      const icon = collection.icons[name]
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="81" height="81" viewBox="0 0 ${icon.width ?? collection.width} ${icon.height ?? collection.height}" color="${theme.tabSelectedColor}">${icon.body}</svg>`
      const path = new URL(`${name}-${mode}.png`, destination)
      const png = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()
      let current
      try {
        current = readFileSync(path)
      }
      catch { /* A new icon has no previous contents. */ }
      if (!current?.equals(png)) {
        if (check)
          throw new Error(`Stale navigation icon: ${name}-${mode}.png. Run pnpm theme:prepare.`)
        writeFileSync(path, png)
      }
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { prepareTheme } = await import('./prepare-theme.mjs')
  prepareTheme({ check: process.argv.includes('--check') })
}
