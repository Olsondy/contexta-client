import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { prepareTheme, readThemeTokens } from '../scripts/prepare-theme.mjs'

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(part => Number.parseInt(part, 16) / 255)
  const linear = channels.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

describe('theme palette boundary', () => {
  it('keeps generated host colors, native navigation and PNG icons synchronized', () => {
    expect(() => prepareTheme({ check: true })).not.toThrow()
  }, 30000)

  it('resolves role aliases using each theme and rejects missing or circular references', () => {
    const fixture = 'page, :root { --ctxa-accent: #ffffff; --ctxa-action: var(--ctxa-accent); } .ctxa-theme-light { --ctxa-accent: #000000; }'
    expect(readThemeTokens(fixture, 'dark')('action')).toBe('#ffffff')
    expect(readThemeTokens(fixture, 'light')('action')).toBe('#000000')
    expect(() => readThemeTokens(fixture, 'light')('missing')).toThrow('Missing theme token')
    expect(() => readThemeTokens(':root { --ctxa-a: var(--ctxa-b); --ctxa-b: var(--ctxa-a); }', 'dark')('a')).toThrow('Circular theme token')
  })

  for (const mode of ['light', 'dark']) {
    it(`${mode} keeps text and primary actions readable on their actual surfaces`, () => {
      const token = readThemeTokens(css, mode)
      expect(contrast(token('action'), token('on-action'))).toBeGreaterThanOrEqual(4.5)
      for (const surface of ['canvas', 'surface', 'surface-muted']) {
        for (const ink of ['ink', 'ink-secondary', 'ink-tertiary', 'accent-strong'])
          expect(contrast(token(ink), token(surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(token('accent'), token(surface)), `accent on ${surface}`).toBeGreaterThanOrEqual(3)
      }
      expect(contrast(token('primary-nav-active'), token('canvas'))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(token('primary-nav-ink-muted'), token('canvas'))).toBeGreaterThanOrEqual(4.5)
      for (const [ink, surface] of [
        ['toast-ink', 'toast-surface'],
        ['toast-positive', 'toast-surface'],
        ['toast-negative', 'toast-surface'],
      ])
        expect(contrast(token(ink), token(surface)), `${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
    })
  }
})
