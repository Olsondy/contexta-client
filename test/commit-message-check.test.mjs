import { describe, expect, it } from 'vitest'
import { checkCommitMessage, findNonEnglishLines } from '../scripts/check-commit-message.mjs'

describe('commit message check', () => {
  it('accepts English subjects and bodies', () => {
    expect(findNonEnglishLines('fix: keep the dock visible\n\nThe dock hid behind the sheet.')).toEqual([])
  })

  it('flags Chinese in the subject or body', () => {
    expect(findNonEnglishLines('fix: 修复底栏\n\nbody')).toEqual(['fix: 修复底栏'])
    expect(findNonEnglishLines('fix: dock\n\n底栏被遮挡')).toEqual(['底栏被遮挡'])
  })

  it('allows English prose that names a Chinese UI label', () => {
    expect(findNonEnglishLines('fix: show the learning card on 我的 as an entry row')).toEqual([])
    expect(findNonEnglishLines('feat: rename the tab to `今日练习`')).toEqual([])
  })

  it('ignores git comment lines', () => {
    expect(findNonEnglishLines('fix: dock\n# 请输入提交说明')).toEqual([])
  })
})

describe('commit message format', () => {
  const ok = message => expect(checkCommitMessage(message)).toEqual([])
  const rejected = message => expect(checkCommitMessage(message)).toHaveLength(1)

  it('requires a conventional type', () => {
    ok('feat: add launch prices')
    ok('fix(dock)!: keep the dock visible')
    rejected('Migrate client static assets to Garage')
    rejected('design: add loading prototypes')
  })

  it('accepts subjects git writes itself', () => {
    ok('Merge pull request #185 from Olsondy/feat/store-launch-price')
    ok('Revert "fix: raise the icon contrast"')
    ok('fixup! fix: keep the dock visible')
  })

  it('rejects AI attribution but keeps human co-authors', () => {
    rejected('fix: dock\n\nCo-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>')
    rejected('fix: dock\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)')
    rejected('fix: dock\n\nCo-authored-by: Codex <codex@openai.com>')
    ok('fix: dock\n\nCo-authored-by: Olsondy <olsondy@users.noreply.github.com>')
  })
})
