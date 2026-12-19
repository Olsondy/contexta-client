import assert from 'node:assert/strict'
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import process from 'node:process'
import { runInNewContext } from 'node:vm'

const diagnostics = resolve('dist/diagnostics')
assert(process.argv[2], 'Pass the fixed-menu diagnostic directory that reproduced the flash.')
const source = resolve(process.argv[2])
assert(source.startsWith(`${diagnostics}${sep}`) && source.split(sep).at(-1).startsWith('fixed-tab-pages-'), 'Source must be a fixed-menu diagnostic package under dist/diagnostics.')
const config = JSON.parse(readFileSync(join(source, 'app.json'), 'utf8'))
const tabs = config.tabBar?.list
assert(config.tabBar?.custom && tabs?.length === 4, 'Expected four custom tab pages.')
const output = resolve(diagnostics, `no-page-host-colors-${Date.now()}`)
cpSync(source, output, { recursive: true, errorOnExist: true, force: false })
const themes = JSON.parse(readFileSync(join(source, 'theme.json'), 'utf8'))
for (const [selected, tab] of tabs.entries()) {
  const path = join(output, `${tab.pagePath}.js`)
  const before = readFileSync(path, 'utf8')
  const calls = before.match(/^ {4}wx\.(?:setNavigationBarColor|setBackgroundColor)\([^\r\n]+\)\r?\n/gm)
  assert.equal(calls?.length, 2, `Expected two page host-color calls in ${tab.pagePath}.`)
  const after = before.replace(/^ {4}wx\.(?:setNavigationBarColor|setBackgroundColor)\([^\r\n]+\)\r?\n/gm, '')
  writeFileSync(path, after)
  for (const theme of ['light', 'dark']) {
    let page
    let update
    runInNewContext(after, {
      Page: value => page = value,
      getCurrentPages: () => [{ route: tab.pagePath }],
      wx: {
        getStorageSync: () => ({ theme }),
        getAppBaseInfo: () => ({ theme: 'light' }),
        setNavigationBarColor: () => assert.fail('Page must not reset navigation colors.'),
        setBackgroundColor: () => assert.fail('Page must not reset host background colors.'),
      },
    })
    page.setData = value => Object.assign(page.data, value)
    page.getTabBar = () => ({ update: value => update = value })
    for (let visit = 0; visit < 3; visit++) {
      page.onShow()
      assert.equal(page.data.canvas, themes[theme].bgColor)
      assert.equal(update.selected, selected)
      assert.equal(update.theme, theme)
      assert.equal(update.hidden, false)
    }
  }
}
function listFiles(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? listFiles(join(root, entry.name))
    : [join(root, entry.name)])
}
const differences = listFiles(source).filter(file => !readFileSync(file).equals(readFileSync(join(output, relative(source, file))))).map(file => relative(source, file).split(sep).join('/')).sort()
assert.deepEqual(differences, tabs.map(tab => `${tab.pagePath}.js`).sort(), 'Only the four page scripts may differ.')
console.log(`Host-color diagnostic package (not a release): ${output}`)
console.log('Verified: only two host-color calls removed per page. Menu, app startup, global styles, themes and configuration unchanged.')
console.log('Verified all four page lifecycles, both themes, three visits each without page host-color calls.')
