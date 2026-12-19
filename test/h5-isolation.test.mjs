import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it } from 'vitest'
import { assertH5Isolation, H5_ISOLATION_MARKER } from '../scripts/h5-isolation.mjs'

const temporaryRoots = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

function directories() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ctxa-h5-test-')))
  temporaryRoots.push(root)
  const sourceRoot = join(root, 'source')
  const isolationRoot = join(root, 'isolated')
  mkdirSync(join(sourceRoot, 'src'), { recursive: true })
  mkdirSync(isolationRoot)
  return { sourceRoot: realpathSync(sourceRoot), isolationRoot: realpathSync(isolationRoot) }
}

describe('h5 compiler isolation', () => {
  it('rejects direct H5 and SSR before configuration generators can write', () => {
    const { sourceRoot } = directories()
    expect(() => assertH5Isolation(sourceRoot, 'h5')).toThrow('isolated source copy')
    expect(() => assertH5Isolation(sourceRoot, 'h5:ssr')).toThrow('isolated source copy')
    expect(() => assertH5Isolation(sourceRoot, 'mp-weixin')).not.toThrow()
  })

  it('requires a distinct physical source tree, not just an environment flag or source link', () => {
    const { sourceRoot, isolationRoot } = directories()
    const marker = JSON.stringify({ sourceRoot, isolationRoot })
    writeFileSync(join(sourceRoot, H5_ISOLATION_MARKER), marker)
    expect(() => assertH5Isolation(sourceRoot, 'h5')).toThrow()
    writeFileSync(join(isolationRoot, H5_ISOLATION_MARKER), marker)
    const link = join(isolationRoot, 'src')
    symlinkSync(join(sourceRoot, 'src'), link, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      expect(() => assertH5Isolation(isolationRoot, 'h5')).toThrow('isolated source copy')
    }
    finally {
      rmSync(link, { recursive: false })
    }
    mkdirSync(link)
    expect(() => assertH5Isolation(isolationRoot, 'h5')).not.toThrow()
  })
})
