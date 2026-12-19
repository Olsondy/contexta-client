import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { H5_ISOLATION_MARKER } from './h5-isolation.mjs'

const sourceRoot = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
const mode = process.argv[2]
if (!['build', 'dev'].includes(mode))
  throw new Error('Expected build or dev mode.')
const isolationRoot = realpathSync(mkdtempSync(join(tmpdir(), 'ctxa-h5-')))
const excluded = new Set(['.git', 'node_modules', 'dist', '.scratch', '.worktrees', '.worktree', '.code-review-graph', '.workbuddy', '.agents', '.claude', '.impeccable', '.fenrir', '.pi', '.local', 'logs'])

function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: isolationRoot,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      PATH: [join(isolationRoot, 'node_modules/.bin'), process.env.PATH].filter(Boolean).join(delimiter),
      UNI_PLATFORM: 'h5',
      UNI_INPUT_DIR: join(isolationRoot, 'src'),
      UNI_OUTPUT_DIR: join(isolationRoot, `dist/${mode === 'build' ? 'build' : 'dev'}/h5`),
    },
  })
  if (result.error)
    throw result.error
  if (result.status !== 0)
    throw new Error(`Isolated H5 ${mode} failed (${result.signal ?? result.status}).`)
}

function cleanup() {
  if (dirname(isolationRoot) !== realpathSync(tmpdir()) || !basename(isolationRoot).startsWith('ctxa-h5-'))
    throw new Error('Refusing cleanup outside the dedicated temporary directory.')
  // Remove the dependency link first; recursive cleanup must never follow it into the checkout.
  const dependencies = join(isolationRoot, 'node_modules')
  if (existsSync(dependencies))
    rmSync(dependencies, { recursive: false, force: true })
  rmSync(isolationRoot, { recursive: true, force: true })
}

try {
  // Copy the working tree, including uncommitted files and local env files; `.local/` (private font masters) stays out.
  // Dependencies may be shared; source and generated configuration must be real copies.
  cpSync(sourceRoot, isolationRoot, {
    recursive: true,
    filter: (path) => {
      const relative = path.slice(sourceRoot.length + 1)
      return !excluded.has(relative.split(/[\\/]/)[0])
    },
  })
  symlinkSync(join(sourceRoot, 'node_modules'), join(isolationRoot, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
  writeFileSync(join(isolationRoot, H5_ISOLATION_MARKER), JSON.stringify({ sourceRoot, isolationRoot }))
  console.log(`H5 ${mode}: using an isolated source copy; primary checkout configuration will not be rewritten.`)
  run(join(isolationRoot, 'scripts/prepare-theme.mjs'))
  // Go through unh so ignored src/pages.json and src/manifest.json are generated inside the copy;
  // a clean checkout (CI) has neither, and the uni CLI reads them before Vite plugins run.
  run(join(isolationRoot, 'node_modules/@uni-helper/unh/dist/cli.mjs'), [mode, 'h5', ...process.argv.slice(3)])
  if (mode === 'build') {
    const output = join(isolationRoot, 'dist/build/h5')
    // The upstream CLI sometimes returns zero even after a compiler error.
    if (!existsSync(join(output, 'index.html')) || !readFileSync(join(output, 'index.html'), 'utf8').includes('<script'))
      throw new Error('H5 compiler did not produce a complete application.')
    const destination = join(sourceRoot, 'dist/build/h5')
    mkdirSync(dirname(destination), { recursive: true })
    rmSync(destination, { recursive: true, force: true })
    cpSync(output, destination, { recursive: true })
    console.log('Isolated H5 build copied to dist/build/h5. Mini Program source and output were preserved.')
  }
}
finally {
  cleanup()
}
