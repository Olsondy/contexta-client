import { describe, expect, it } from 'vitest'
import { describeBadgeGallery } from '@/domain/growth-badges'
import { badgeCatalog } from './helpers/badges'

describe('account medal presentation', () => {
  it('distinguishes unknown, empty catalog and an available catalog without earned medals', () => {
    expect(describeBadgeGallery(null)).toBeNull()
    expect(describeBadgeGallery({ badges: [], badgeCatalog: [] })).toEqual([])
    expect(describeBadgeGallery({ badges: [], badgeCatalog })?.map(item => item.earned)).toEqual(Array.from({ length: 7 }).fill(false))
  })

  it('uses catalog order, counts each award once and omits awards missing metadata', () => {
    const gallery = describeBadgeGallery({ badgeCatalog, badges: [
      { badgeId: 'sevenPracticeDays', grantedAt: '2026-10-14T03:00:00Z' },
      { badgeId: 'missingMetadata', grantedAt: '2026-10-14T03:00:00Z' },
      { badgeId: 'sevenPracticeDays', grantedAt: '2026-10-14T03:00:00Z' },
    ] })!
    expect(gallery.map(item => item.id)).toEqual(badgeCatalog.map(item => item.id))
    expect(gallery.filter(item => item.earned)).toHaveLength(1)
    expect(gallery[2]).toMatchObject({ name: '七日同行', earned: true, date: '10 月 14 日' })
  })

  it('uses published gray/color references and never invents a grant date', () => {
    expect(describeBadgeGallery({ badgeCatalog, badges: [] })?.[0].artworkUrl).toBe(badgeCatalog[0].grayscaleUrl)
    const gallery = describeBadgeGallery({ badgeCatalog, badges: [{ badgeId: badgeCatalog[0].id, grantedAt: 'unreadable' }] })!
    expect(gallery[0]).toMatchObject({ earned: true, date: '', artworkUrl: badgeCatalog[0].colorUrl })
  })

  it('reflects custom medals and edited names, descriptions, material and versioned resources', () => {
    const custom = { ...badgeCatalog[0], id: 'badge-custom_1', name: '远行', description: '后台更新的说明', material: 'gold' as const, colorUrl: 'https://assets.example/new-version/color.png' }
    const gallery = describeBadgeGallery({ badgeCatalog: [custom, ...badgeCatalog], badges: [{ badgeId: custom.id, grantedAt: '2026-10-14T03:00:00Z' }] })!
    expect(gallery[0]).toMatchObject({ ...custom, earned: true, artworkUrl: custom.colorUrl })
    expect(gallery[7]).toMatchObject({ material: 'gold', earned: false })
  })
})
