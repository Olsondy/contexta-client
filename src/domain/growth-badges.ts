/** Current display metadata, supplied with the account overview. Rules stay on the Server. */
export interface BadgeDefinition {
  id: string
  name: string
  description: string
  material: 'silver' | 'gold'
  version: string
  colorUrl: string
  grayscaleUrl: string
}

export interface BadgeGalleryItem extends BadgeDefinition {
  earned: boolean
  date: string
  artworkUrl: string
}

/** A null overview is unknown, never an empty collection. No award rules run here. */
export function describeBadgeGallery(
  growth: { badges: readonly { badgeId: string, grantedAt: string }[], badgeCatalog: readonly BadgeDefinition[] } | null,
): BadgeGalleryItem[] | null {
  if (growth === null)
    return null
  return growth.badgeCatalog.map((badge) => {
    const record = growth.badges.find(record => record.badgeId === badge.id)
    const earned = Boolean(record)
    return {
      ...badge,
      earned,
      date: record ? formatBadgeDate(record.grantedAt) : '',
      artworkUrl: earned ? badge.colorUrl : badge.grayscaleUrl,
    }
  })
}

/** The day a badge was earned, in the learner's local calendar; empty when the date is unreadable. */
export function formatBadgeDate(grantedAt: string): string {
  const date = new Date(grantedAt)
  if (Number.isNaN(date.getTime()))
    return ''
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}
