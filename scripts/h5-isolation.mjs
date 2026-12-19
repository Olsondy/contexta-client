import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

export const H5_ISOLATION_MARKER = '.ctxa-h5-isolation.json'

/** Run before Vite plugins can rewrite pages.json or manifest.json. */
export function assertH5Isolation(root, platform) {
  if (platform !== 'h5' && platform !== 'h5:ssr')
    return

  const markerPath = join(root, H5_ISOLATION_MARKER)
  if (existsSync(markerPath)) {
    const marker = JSON.parse(readFileSync(markerPath, 'utf8'))
    if (realpathSync(root) === marker.isolationRoot
      && realpathSync(root) !== realpathSync(marker.sourceRoot)
      && realpathSync(join(root, 'src')) !== realpathSync(join(marker.sourceRoot, 'src'))) {
      return
    }
  }
  throw new Error('H5 must run in an isolated source copy. Use pnpm build:h5 or pnpm dev:h5; direct unh/uni/vite H5 commands in this checkout are prohibited.')
}
