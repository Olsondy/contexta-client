import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import themes from '../src/theme.json'

const preference = vi.hoisted(() => ({ store: undefined as unknown }))
vi.mock('@/stores/preferences', () => ({ usePreferenceStore: () => preference.store }))

describe('page canvas theme', () => {
  it('keeps already-created page styles aligned with the resolved preference', async () => {
    const resolvedTheme = ref<'light' | 'dark'>('light')
    preference.store = { resolvedTheme }
    const { usePageCanvas } = await import('../src/composables/usePageCanvas')
    const firstPage = usePageCanvas()
    const cachedPage = usePageCanvas()
    for (const mode of ['light', 'dark', 'light'] as const) {
      resolvedTheme.value = mode
      const expected = `background-color: ${themes[mode].bgColor};`
      expect(firstPage.value).toBe(expected)
      expect(cachedPage.value).toBe(expected)
    }
  })
})
