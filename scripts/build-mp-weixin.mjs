import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import process from 'node:process'

const environment = process.argv[2]
if (!['staging', 'production'].includes(environment))
  throw new Error('Expected staging or production.')

const output = resolve(`dist/build/mp-weixin-${environment}`)

function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      PATH: [resolve('node_modules/.bin'), process.env.PATH].filter(Boolean).join(delimiter),
      UNI_OUTPUT_DIR: output,
    },
  })
  if (result.error)
    throw result.error
  if (result.status !== 0)
    process.exit(result.status ?? 1)
}

// The upstream CLI sometimes returns zero after a compiler error; without app.json
// the output check cannot pass on a package left over from an earlier build.
rmSync(join(output, 'app.json'), { force: true })
run('scripts/prepare-theme.mjs')
run('node_modules/@uni-helper/unh/dist/cli.mjs', ['build', 'mp-weixin', '--mode', environment])
run('scripts/check-mp-generated-output.mjs', ['--env', environment])
console.log(`Import this folder in WeChat DevTools (${environment}): ${output}`)
// WeChat takes the upload version by hand, while the app shows the one from package.json.
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
console.log(`上传时请填写版本号：${version}`)
