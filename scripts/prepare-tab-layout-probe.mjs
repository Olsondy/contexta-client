import assert from 'node:assert/strict'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

// Clone a built package so the running compiler and application sources stay untouched.
const source = resolve('dist/build/mp-weixin-production')
const config = JSON.parse(readFileSync(`${source}/app.json`, 'utf8'))
const tabs = config.tabBar?.list
assert(config.tabBar?.custom && tabs?.length === 4, 'Build the current WeChat application first.')
for (const file of ['index.js', 'index.wxml', 'index.wxss', 'theme.generated.wxss']) {
  assert.equal(readFileSync(`${source}/custom-tab-bar/${file}`, 'utf8'), readFileSync(`src/custom-tab-bar/${file}`, 'utf8'), `Stale build: custom-tab-bar/${file}`)
}
const output = resolve(`dist/diagnostics/native-tab-pages-${Date.now()}`)
cpSync(source, output, { recursive: true, errorOnExist: true, force: false })

// Keep app startup, global WXSS, theme configuration, tab routes and native menu unchanged.
// Replace only the four page trees and their lifecycle code; no learning data is fabricated.
const themes = JSON.parse(readFileSync(`${source}/theme.json`, 'utf8'))
const runtime = `/* global Page, wx */
const themes = ${JSON.stringify(themes)}
Page({
  data: { canvas: themes.light.bgColor, ink: themes.light.inkColor },
  onShow() {
    const preference = wx.getStorageSync('ctxa.preferences.v1')
    const theme = preference && (preference.theme === 'light' || preference.theme === 'dark')
      ? preference.theme : (wx.getAppBaseInfo().theme === 'dark' ? 'dark' : 'light')
    const colors = themes[theme]
    this.setData({ canvas: colors.bgColor, ink: colors.inkColor })
    wx.setNavigationBarColor({ frontColor: colors.navTxtStyle === 'white' ? '#ffffff' : '#000000', backgroundColor: colors.navBgColor })
    wx.setBackgroundColor({ backgroundColor: colors.bgColor, backgroundColorTop: colors.bgColorTop, backgroundColorBottom: colors.bgColorBottom })
    const pages = getCurrentPages()
    const selected = ${JSON.stringify(tabs.map(tab => tab.pagePath))}.indexOf(pages[pages.length - 1].route)
    const bar = this.getTabBar()
    if (bar) bar.update({ selected, theme, hidden: false })
  }
})
`
const style = `.tab-layout-probe {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 180rpx 40rpx calc(240rpx + env(safe-area-inset-bottom));
}
.tab-layout-probe text { display: block; margin-bottom: 24rpx; font-size: 16px; line-height: 1.6; }
`
for (const [selected, tab] of tabs.entries()) {
  const path = `${output}/${tab.pagePath}`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.js`, runtime)
  writeFileSync(`${path}.json`, '{}\n')
  writeFileSync(`${path}.wxss`, style)
  writeFileSync(`${path}.wxml`, `<view class="tab-layout-probe" style="background: {{canvas}}; color: {{ink}};">
  <text>布局排查包 · ${tab.text}</text>
  <text>此页只验证菜单切换，不提供学习功能。</text>
  <text>当前悬浮菜单、主题、全局样式与应用启动逻辑保留；业务页及 AppShell 不加载。</text>
</view>\n`)

  // Exercise the emitted native page lifecycle without a simulator or account.
  for (const theme of ['light', 'dark']) {
    let page
    let update
    const noop = () => {}
    runInNewContext(runtime, {
      Page: value => page = value,
      getCurrentPages: () => [{ route: tab.pagePath }],
      wx: {
        getStorageSync: () => ({ theme }),
        getAppBaseInfo: () => ({ theme: 'light' }),
        setNavigationBarColor: noop,
        setBackgroundColor: noop,
      },
    })
    page.setData = value => Object.assign(page.data, value)
    page.getTabBar = () => ({ update: value => update = value })
    page.onShow()
    assert.equal(page.data.canvas, themes[theme].bgColor)
    assert.equal(update.selected, selected)
    assert.equal(update.theme, theme)
    assert.equal(update.hidden, false)
  }
}
for (const file of ['app.json', 'app.js', 'app.wxss', 'theme.json', 'custom-tab-bar/index.js', 'custom-tab-bar/index.wxml', 'custom-tab-bar/index.wxss'])
  assert(readFileSync(`${source}/${file}`).equals(readFileSync(`${output}/${file}`)), `Unexpected change: ${file}`)
console.log(`Native-page diagnostic package (not a release): ${output}`)
console.log('Verified all four page lifecycles in both themes; app, global styles and tab bar are byte-identical to the build.')
