export type AccountAvatarFallbackTheme = 'light' | 'dark'

const FALLBACK_BY_THEME: Record<AccountAvatarFallbackTheme, string> = {
  light: '/static/contexta-mark-context-lens-ink.svg',
  dark: '/static/contexta-mark-context-lens.svg',
}

/**
 * Resolves the bundled brand mark shown when an account avatar is missing or
 * fails to load. It is presentation only and never persisted or sent back to
 * the Server.
 */
export function getAccountAvatarFallbackUrl(theme: AccountAvatarFallbackTheme): string {
  return FALLBACK_BY_THEME[theme]
}
