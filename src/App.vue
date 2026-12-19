<script setup lang="ts">
import { syncHostTheme } from '@/adapters/theme'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { fontReadiness } from '@/services/font-readiness'
import { usePreferenceStore } from '@/stores/preferences'
import { BRAND_INTRO_CJK_FONT, BRAND_INTRO_LATIN_FONT } from '@/styles/brand-intro-fonts.generated'

const preferences = usePreferenceStore()

watch(preferences.resolvedTheme, (theme) => {
  // #ifdef H5
  document.documentElement.dataset.ctxaTheme = theme
  // #endif

  // #ifdef MP-WEIXIN
  syncHostTheme(theme)
  // #endif
}, { immediate: true })

onLaunch(() => {
  // #ifdef MP-WEIXIN
  loadFonts()
  // #endif

  void bootstrapApplication().catch(() => { /* The shared app shell renders session failures. */ })
})

onShow(() => {
  void bootstrapApplication({ retrySessionConfirmation: true }).catch(() => { /* The shared app shell renders session failures. */ })
})

// #ifdef MP-WEIXIN
const FONT_BASE = 'https://assets.mycontexta.com/fonts'

function loadFonts() {
  // The brand intro lockup is registered from memory first, so its first frame needs no network.
  for (const face of [BRAND_INTRO_LATIN_FONT, BRAND_INTRO_CJK_FONT]) {
    wx.loadFontFace({
      family: face.family,
      source: face.source,
      desc: { weight: face.weight },
      global: true,
      fail: (error) => {
        console.error(`[Contexta] Failed to register intro font "${face.family}".`, error)
      },
    })
  }

  // Tsanger YuYang keeps 400 and 700 only (issue #67); other weights resolve to the nearest face.
  const faces: Array<{ family: string, file: string, weight: string }> = [
    { family: 'Tsanger YuYang', file: 'tsanger-yuyang-W02-400.woff2', weight: '400' },
    { family: 'Tsanger YuYang', file: 'tsanger-yuyang-W05-700.woff2', weight: '700' },
    { family: 'Satoshi', file: 'satoshi-latin-400-normal.woff2', weight: '400' },
    { family: 'Satoshi', file: 'satoshi-latin-700-normal.woff2', weight: '700' },
    { family: 'Satoshi', file: 'satoshi-latin-500-normal.woff2', weight: '500' },
    { family: 'Satoshi', file: 'satoshi-latin-900-normal.woff2', weight: '900' },
    { family: 'Satoshi', file: 'satoshi-latin-300-normal.woff2', weight: '300' },
    { family: 'Jaldi', file: 'jaldi-latin-700-normal.woff2', weight: '700' },
  ]

  let pending = faces.length
  for (const { family, file, weight } of faces) {
    wx.loadFontFace({
      family,
      source: `url('${FONT_BASE}/${file}')`,
      desc: { weight },
      global: true,
      fail: (error) => {
        console.error(`[Contexta] Failed to load font "${family}" from ${file}.`, error)
      },
      complete: () => {
        pending--
        if (pending === 0)
          fontReadiness.markSettled()
      },
    })
  }
}
// #endif
</script>
