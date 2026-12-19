import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import process from 'node:process'

const diagnostics = resolve('dist/diagnostics')
assert(process.argv[2], 'Pass the native-page diagnostic directory that reproduced the flash.')
const source = resolve(process.argv[2])
assert(source.startsWith(`${diagnostics}${sep}`), 'Source must be a package under dist/diagnostics.')
assert(source.split(sep).at(-1).startsWith('native-tab-pages-'), 'Source must be the native-page diagnostic package.')
const baseline = '51839de'
const fromBaseline = file => execFileSync('git', ['show', `${baseline}:src/custom-tab-bar/${file}`])
// Verify the baseline has identical menu logic before changing only its visual layout.
const normalize = value => value.toString().replace(/\r\n/g, '\n')
assert.equal(normalize(readFileSync(join(source, 'custom-tab-bar/index.js'))), normalize(fromBaseline('index.js')), 'Menu logic differs from the fixed-menu baseline.')
const changed = ['index.wxml', 'index.wxss', 'theme.generated.wxss'].map(file => `custom-tab-bar/${file}`)
const output = resolve(diagnostics, `fixed-tab-pages-${Date.now()}`)
cpSync(source, output, { recursive: true, errorOnExist: true, force: false })
for (const file of changed)
  writeFileSync(join(output, file), fromBaseline(file.split('/').at(-1)))

function listFiles(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? listFiles(join(root, entry.name))
    : [join(root, entry.name)])
}
const differences = listFiles(source).filter(file => !readFileSync(file).equals(readFileSync(join(output, relative(source, file))))).map(file => relative(source, file).split(sep).join('/')).sort()
assert.deepEqual(differences, [...changed].sort(), 'Only the three native menu layout files may differ.')
console.log(`Fixed-menu diagnostic package (not a release): ${output}`)
console.log(`Verified: only ${differences.join(', ')} differ from the tested native-page package.`)
