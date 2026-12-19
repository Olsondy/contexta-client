import { computed } from 'vue'
import { getThemeColors } from '@/adapters/theme'
import { usePreferenceStore } from '@/stores/preferences'

/** The theme class inside AppShell cannot style the native page ancestor. */
export function usePageCanvas() {
  const preferences = usePreferenceStore()
  return computed(() => `background-color: ${getThemeColors(preferences.resolvedTheme.value).bgColor};`)
}
