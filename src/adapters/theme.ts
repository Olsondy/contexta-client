import type { ResolvedTheme } from '@/stores/preferences'
import themes from '@/theme.json'

/** Generated host colors; tokens.css remains the editable source. */
export function getThemeColors(theme: ResolvedTheme) {
  return themes[theme]
}

export function syncHostTheme(theme: ResolvedTheme) {
  // #ifdef MP-WEIXIN
  const colors = getThemeColors(theme)
  uni.setNavigationBarColor({
    frontColor: colors.navTxtStyle === 'white' ? '#ffffff' : '#000000',
    backgroundColor: colors.navBgColor,
  })
  uni.setBackgroundColor({
    backgroundColor: colors.bgColor,
    backgroundColorTop: colors.bgColorTop,
    backgroundColorBottom: colors.bgColorBottom,
  })
  // #endif
}
