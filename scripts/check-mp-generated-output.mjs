import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { runInNewContext } from 'node:vm'
import { loadEnv } from 'vite'
import { checkBottomSheetOutput } from './check-mp-bottom-sheet-output.mjs'
import { assertPageMotionVisibility } from './check-page-motion-css.mjs'

const { values: { env: packageEnvironment }, positionals } = parseArgs({
  allowPositionals: true,
  options: { env: { type: 'string', default: 'production' } },
})
const apiOrigins = { staging: 'https://api-staging.mycontexta.com', production: 'https://api.mycontexta.com' }
if (!Object.hasOwn(apiOrigins, packageEnvironment))
  throw new Error('--env must be staging or production')
const outputRoot = positionals[0] || `dist/build/mp-weixin-${packageEnvironment}`

const primaryPages = ['pages/index', 'pages/saved/index', 'pages/today/index', 'pages/profile/index']
const secondaryPages = ['pages/account/index', 'pages/badges/index', 'pages/buddies/index', 'pages/onboarding/index', 'pages/session/index', 'pages/wordbooks/index']
for (const page of [...primaryPages, ...secondaryPages]) {
  const wxml = readFileSync(join(outputRoot, `${page}.wxml`), 'utf8')
  if (!/^\s*<page-meta\s[^>]*page-style=/.test(wxml))
    throw new Error(`WeChat page canvas must be the first native node: ${page}`)
}
for (const page of primaryPages) {
  const wxml = readFileSync(join(outputRoot, `${page}.wxml`), 'utf8')
  if (!wxml.includes('ctxa-page-motion') || !wxml.includes('ctxa-motion-layer') || wxml.includes('data-animation-controller'))
    throw new Error(`WeChat primary page must use shared depth motion instead of Slide Enter: ${page}`)
}
const globalMotionStyle = readFileSync(join(outputRoot, 'app.wxss'), 'utf8')
assertPageMotionVisibility(globalMotionStyle)
for (const rule of ['ctxa-focus-enter', 'ctxa-focus-exit', 'ctxa-focus-layer', 'ctxa-motion-repeat', 'ctxa-stagger-4']) {
  if (!globalMotionStyle.includes(rule))
    throw new Error(`Missing global UnoCSS motion rule: ${rule}`)
}

function listFiles(directory) {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })
}

const outputFiles = listFiles(outputRoot)
const wxmlFiles = outputFiles.filter(path => path.endsWith('.wxml'))
const runtimeFiles = outputFiles.filter(path => /\.(?:js|wxml|wxss)$/.test(path))
const failures = []
const sessionEntry = join(outputRoot, 'pages/session/index.js')
if (!outputFiles.includes(sessionEntry) || !readFileSync(sessionEntry, 'utf8').includes('wx.createPage('))
  failures.push('session route must contain its compiled Vue page registration')
const navigationModule = join(outputRoot, 'config/navigation.js')
if (!outputFiles.includes(navigationModule))
  failures.push('shared navigation is missing its independent JavaScript module')
else if (/createPage|createComponent/.test(readFileSync(navigationModule, 'utf8')))
  failures.push('shared navigation must not contain page or component registration')
const dockRuntime = readFileSync(join(outputRoot, 'components/ctxa/FloatingDock.js'), 'utf8')
if (dockRuntime.includes('._a_hidden'))
  failures.push('answer dock visibility was rewritten as an UnoCSS utility instead of a reactive condition')
if (!dockRuntime.includes('config/navigation.js') || dockRuntime.includes('cGFnZXMvc2Vzc2lvbi9pbmRleC52dWU'))
  failures.push('answer dock must import navigation data without importing session page registration')
const buddyBundleRuntime = readFileSync(join(outputRoot, 'data/buddy/bundle-repository.js'), 'utf8')
if (/\buni\s*[.,;)]/.test(buddyBundleRuntime))
  failures.push('buddy bundle repository contains an untransformed uni runtime reference')
let bottomSheetWxs = ''
try {
  bottomSheetWxs = await checkBottomSheetOutput(outputRoot)
}
catch (error) {
  failures.push(`BottomSheet WXS output: ${error.message}`)
}

const appConfig = JSON.parse(readFileSync(join(outputRoot, 'app.json'), 'utf8'))
const tabPages = ['pages/saved/index', 'pages/index', 'pages/today/index', 'pages/profile/index']
if (appConfig.tabBar?.custom !== true || JSON.stringify(appConfig.tabBar?.list?.map(item => item.pagePath)) !== JSON.stringify(tabPages))
  failures.push('mini-program output is missing the four custom tabBar pages')

for (const filename of ['index.js', 'index.json', 'index.wxml', 'index.wxss', 'theme.generated.wxss', 'navigation.generated.js']) {
  if (!outputFiles.includes(join(outputRoot, 'custom-tab-bar', filename)))
    failures.push(`mini-program output is missing custom-tab-bar/${filename}`)
}

const themes = JSON.parse(readFileSync(join(outputRoot, 'theme.json'), 'utf8'))
const sourceThemes = JSON.parse(readFileSync('src/theme.json', 'utf8'))
if (JSON.stringify(themes) !== JSON.stringify(sourceThemes))
  failures.push('mini-program host colors differ from the generated source palette')
const nativeThemePath = join(outputRoot, 'custom-tab-bar/theme.generated.wxss')
if (outputFiles.includes(nativeThemePath)) {
  const nativeTheme = readFileSync(nativeThemePath, 'utf8')
  if (nativeTheme !== readFileSync('src/custom-tab-bar/theme.generated.wxss', 'utf8'))
    failures.push('mini-program native navigation colors differ from the generated source palette')
  const nativeStyle = readFileSync(join(outputRoot, 'custom-tab-bar/index.wxss'), 'utf8')
  if (!nativeStyle.includes('@import "./theme.generated.wxss"'))
    failures.push('mini-program native navigation does not import its generated palette')
}
for (const item of appConfig.tabBar?.list || []) {
  for (const key of ['iconPath', 'selectedIconPath']) {
    const path = item[key]
    const paths = path?.startsWith('@')
      ? Object.values(themes).map(theme => theme[path.slice(1)])
      : [path]
    for (const iconPath of paths) {
      if (!iconPath || !outputFiles.includes(join(outputRoot, iconPath.replace(/^\//, ''))))
        failures.push(`tabBar ${item.pagePath} ${key} references a missing local icon`)
    }
  }
}

const shellConfig = JSON.parse(readFileSync(join(outputRoot, 'components/ctxa/AppShell.json'), 'utf8'))
if (Object.values(shellConfig.usingComponents || {}).some(path => /BottomNav/.test(path)))
  failures.push('mini-program AppShell still renders the self-drawn bottom navigation')
const shellWxml = readFileSync(join(outputRoot, 'components/ctxa/AppShell.wxml'), 'utf8')
if (!shellWxml.includes('<slot'))
  failures.push('mini-program AppShell is missing its page content slot')
const shellRuntime = readFileSync(join(outputRoot, 'components/ctxa/AppShell.js'), 'utf8')
const shellWxss = readFileSync(join(outputRoot, 'components/ctxa/AppShell.wxss'), 'utf8')
const brandIntroRuntime = readFileSync(join(outputRoot, 'components/ctxa/BrandIntro.js'), 'utf8')
if (!shellWxml.includes('ctxa-session-gate') || !shellRuntime.includes('暂时无法加载学习内容，请稍后再试'))
  failures.push('mini-program AppShell is missing the global session failure gate')
if (!shellWxml.includes('<ctxa-brand-intro'))
  failures.push('mini-program AppShell is missing the cold-launch brand intro')
if (brandIntroRuntime.includes('brandIntroSeen') || brandIntroRuntime.includes('markBrandIntroSeen'))
  failures.push('mini-program brand intro still uses a cross-launch persistence marker')
const brandIntroWxml = readFileSync(join(outputRoot, 'components/ctxa/BrandIntro.wxml'), 'utf8')
const brandIntroWxss = readFileSync(join(outputRoot, 'components/ctxa/BrandIntro.wxss'), 'utf8')
if (!['brand-intro__title-motion', 'brand-intro__subtitle-motion', 'Contexta', '语境助手'].every(part => brandIntroWxml.includes(part)))
  failures.push('mini-program brand intro is missing the two-line brand lockup')
if (!['ctxa-brand-slide-title', 'ctxa-brand-slide-subtitle', 'ctxa-brand-slide-curtain', 'var(--ctxa-brand-intro-canvas)', 'var(--ctxa-brand-intro-ink)'].every(part => brandIntroWxss.includes(part)) || !/animation-delay:\s*var\(--ctxa-brand-intro-offset\)/.test(brandIntroWxss))
  failures.push('mini-program brand intro is missing the theme-aware slide motion')
if (brandIntroWxml.includes('<canvas') || brandIntroRuntime.includes('destination-out'))
  failures.push('mini-program brand intro still includes the old canvas reveal')
if (!shellWxss.includes('var(--ctxa-primary-nav-space) + env(safe-area-inset-bottom)'))
  failures.push('mini-program AppShell does not reserve the custom tab bar and bottom safe area')
const customTabBarRuntime = readFileSync(join(outputRoot, 'custom-tab-bar/index.js'), 'utf8')
if (!customTabBarRuntime.includes('const initialHidden = true'))
  failures.push('custom tab bar can appear before the global session gate resolves')

const accountPageConfig = JSON.parse(readFileSync(join(outputRoot, 'pages/account/index.json'), 'utf8'))
if (!Object.values(accountPageConfig.usingComponents || {}).some(path => /AppShell/.test(path)))
  failures.push('account page is missing the shared safe-area and theme shell')
const appRuntime = readFileSync(join(outputRoot, 'app.js'), 'utf8')
if (appRuntime.includes('/pages/account/index?intent=wechat&entry=launch'))
  failures.push('application startup still redirects all request failures to the account page')
if (appRuntime.includes('暂时无法登录，请稍后重试'))
  failures.push('application startup still displays a session failure toast')

// Execute the actual built configuration and adapter before any page can mount.
// Stub only the host API (and its uni-app vendor export), not the selection logic.
try {
  const developmentOutput = resolve(outputRoot) === resolve('dist/dev/mp-weixin')
  const accountRuntime = readFileSync(join(outputRoot, 'config/account-runtime.js'), 'utf8')
  const adapterPath = join(outputRoot, 'adapters/wechat-environment.js')
  const environmentAdapter = existsSync(adapterPath) ? readFileSync(adapterPath, 'utf8') : ''
  function initializeRuntime(envVersion) {
    let hostReads = 0
    const wx = {
      getAccountInfoSync() {
        hostReads++
        return { miniProgram: { envVersion } }
      },
    }
    const adapterExports = {}
    runInNewContext(environmentAdapter, {
      exports: adapterExports,
      wx,
      require(id) {
        if (id !== '../common/vendor.js')
          throw new Error(`Unexpected environment adapter dependency: ${id}`)
        return { wx$1: wx }
      },
    }, { timeout: 1_000 })
    const runtimeExports = {}
    runInNewContext(accountRuntime, {
      exports: runtimeExports,
      URL: undefined,
      require(id) {
        if (id === '../common/vendor.js')
          return { wx$1: wx }
        if (id !== '../adapters/wechat-environment.js')
          throw new Error(`Unexpected account runtime dependency: ${id}`)
        return adapterExports
      },
    }, { timeout: 1_000 })
    return { config: runtimeExports.accountRuntimeConfig, hostReads }
  }
  const localOrigin = loadEnv('development', process.cwd(), 'VITE_').VITE_API_BASE_URL?.trim().replace(/\/+$/, '')
  // The build command picks the Server; a released package always uses production.
  for (const [version, uploadOrigin] of [
    ['develop', apiOrigins[packageEnvironment]],
    ['trial', apiOrigins[packageEnvironment]],
    ['release', apiOrigins.production],
  ]) {
    const { config, hostReads } = initializeRuntime(version)
    const expectedOrigin = developmentOutput ? localOrigin : uploadOrigin
    if (config.backendMode !== 'remote' || config.apiBaseUrl !== expectedOrigin || hostReads !== (developmentOutput ? 0 : 1) || !Object.isFrozen(config))
      throw new Error(`Built ${version} configuration did not select and freeze ${expectedOrigin}`)
  }
  let refusedUnknownEnvironment = false
  try {
    initializeRuntime('unknown')
  }
  catch {
    refusedUnknownEnvironment = true
  }
  if (refusedUnknownEnvironment === developmentOutput)
    throw new Error('Built configuration did not respect the development/upload environment boundary')
}
catch (error) {
  failures.push(`Built WeChat API environment selection: ${error.message}`)
}

for (const path of wxmlFiles) {
  const source = readFileSync(path, 'utf8')
  for (const tag of source.matchAll(/<[^>]+>/g)) {
    const eventNames = [...tag[0].matchAll(/\s(?:bind|catch|capture-bind|capture-catch):?([\w-]+)=/g)]
      .map(match => match[1])
    const duplicates = eventNames.filter((name, index) => eventNames.indexOf(name) !== index)
    if (duplicates.length)
      failures.push(`${path}: duplicate event attributes (${[...new Set(duplicates)].join(', ')})`)
  }
}

// Vue's development vendor includes guarded browser feature detection.
// Check application code; that guarded dependency code does not run on WeChat.
const miniProgramRuntime = runtimeFiles.filter(path => path !== join(outputRoot, 'common/vendor.js'))
  .map(path => `${path}\n${readFileSync(path, 'utf8')}`)
  .join('\n')

const browserGlobalFix = 'wrap the code in `// #ifdef H5` or move it behind a platform adapter with a WeChat equivalent'
for (const browserGlobal of ['document.', 'window.', 'globalThis.sessionStorage', 'new URL(', 'new ResizeObserver(']) {
  if (miniProgramRuntime.includes(browserGlobal))
    failures.push(`mini-program output contains browser-only global ${browserGlobal}; ${browserGlobalFix}`)
}
if (/(?<![.\w])requestAnimationFrame\(/.test(miniProgramRuntime))
  failures.push(`mini-program output contains browser-only global requestAnimationFrame(; ${browserGlobalFix}`)
// A bare call is the browser API; WXS ComponentDescriptor exposes `descriptor.getComputedStyle(...)`.
if (/(?<![.\w])getComputedStyle\(/.test(miniProgramRuntime))
  failures.push(`mini-program output contains browser-only global getComputedStyle(; ${browserGlobalFix}`)

const sessionWxml = readFileSync(join(outputRoot, 'pages/session/index.wxml'), 'utf8')
if (!sessionWxml.includes('内容已更新'))
  failures.push('session output is missing the content-updated state')
// The node carrying slot="actions" must be the flex row itself; a plain block wrapper stacks the header actions vertically.
if (!/<view class="session-header-actions flex items-center[^"]*" slot="actions">/.test(sessionWxml))
  failures.push('practice header actions must sit in one flex row inside the slot wrapper')
// The analysis lives in CtxaQuestionExplanation, shared with the challenge page (Client ADR 0044 §5).
const explanationWxml = readFileSync(join(outputRoot, 'components/ctxa/QuestionExplanation.wxml'), 'utf8')
if (!/wx:else[^>]*class="explanation-page/.test(sessionWxml)
  || !/<ctxa-question-explanation wx:if="\{\{[^}]+\}\}"/.test(sessionWxml)
  || !/wx:if="\{\{[^}]+\}\}"[^>]*class="analysis-section/.test(explanationWxml)) {
  failures.push('session analysis is not conditionally absent before feedback')
}

const accountOutput = [
  join(outputRoot, 'pages/account/index.wxml'),
  join(outputRoot, 'pages/account/index.js'),
  join(outputRoot, 'pages/profile/index.wxml'),
  join(outputRoot, 'pages/profile/index.js'),
].map(path => readFileSync(path, 'utf8')).join('\n')
const profileWxml = readFileSync(join(outputRoot, 'pages/profile/index.wxml'), 'utf8')
const profileRuntime = readFileSync(join(outputRoot, 'pages/profile/index.js'), 'utf8')
const learningRuntime = readFileSync(join(outputRoot, 'pages/index.js'), 'utf8')
const learningWxml = readFileSync(join(outputRoot, 'pages/index.wxml'), 'utf8')
const wordbooksWxml = readFileSync(join(outputRoot, 'pages/wordbooks/index.wxml'), 'utf8')
const wordbooksRuntime = readFileSync(join(outputRoot, 'pages/wordbooks/index.js'), 'utf8')
const publicMetadataRuntime = readFileSync(join(outputRoot, 'config/public-app-metadata.js'), 'utf8')
const buttonWxml = readFileSync(join(outputRoot, 'components/ctxa/Button.wxml'), 'utf8')
if (/本地访客|访客模式/.test(accountOutput))
  failures.push('WeChat account output still labels unauthenticated users as local guests')
if (!/隐私政策|隐私保护指引/.test(accountOutput) || !accountOutput.includes('未登录'))
  failures.push('WeChat account output is missing sign-in or privacy-policy entry')
if (!profileWxml.includes('role="checkbox"') || !profileWxml.includes('同意并登录'))
  failures.push('WeChat profile output is missing the visible login privacy agreement')
if (!profileRuntime.includes('agreePrivacyAuthorization') || !buttonWxml.includes('bindagreeprivacyauthorization='))
  failures.push('WeChat login output is missing the native privacy authorization event')
const accountPageWxml = readFileSync(join(outputRoot, 'pages/account/index.wxml'), 'utf8')
if (/隐私政策|隐私保护指引/.test(accountPageWxml))
  failures.push('WeChat account management page still contains the obsolete footer privacy entry')
const savedWxml = readFileSync(join(outputRoot, 'pages/saved/index.wxml'), 'utf8')
if (savedWxml.includes('本地收藏'))
  failures.push('WeChat saved page still contains the H5-only local bookmark note')
// ADR 0025: 我的 opens 我的档案 when signed in; account details and operations live there.
if (!profileRuntime.includes('/pages/account/index'))
  failures.push('WeChat profile output no longer opens 我的档案 from the account row')
if (profileWxml.includes('退出当前账户') || profileWxml.includes('申请注销账户') || profileWxml.includes('getPhoneNumber'))
  failures.push('WeChat profile output still carries account operations that belong to 我的档案')
if (
  !accountPageWxml.includes('退出当前账户')
  || !accountPageWxml.includes('申请注销账户')
  || !accountPageWxml.includes('撤销注销申请')
  || !accountPageWxml.includes('open-type="getPhoneNumber"')
  || !accountPageWxml.includes('type="nickname"')
) {
  failures.push('WeChat 我的档案 output is missing profile rows or account operations')
}
if (!profileWxml.includes('服务支持') || !profileWxml.includes('内容说明') || !profileWxml.includes('open-type="contact"'))
  failures.push('WeChat profile output is missing native customer service or content information')
// The profile footer shows `v<version>`; the word 版本 only lives in its aria-label, compiled into the page script.
if (
  !/>\s*v\{\{/.test(profileWxml)
  || !profileRuntime.includes('版本 ${')
  || !profileRuntime.includes('PUBLIC_APP_VERSION')
  || !profileRuntime.includes('PUBLIC_LEGAL_SUBJECT_NAME')
  || !profileRuntime.includes('PUBLIC_MINI_PROGRAM_FILING_NUMBER')
  || !publicMetadataRuntime.includes('广州增城奥尔森迪网络科技工作室')
  || !publicMetadataRuntime.includes('粤ICP备2026122136号-1X')
) {
  failures.push('WeChat profile output is missing public version or filing information')
}
// ADR 0025: one coordinator opens onboarding and the first wordbook choice for every first-run
// trigger; it must keep navigation history, and the learning and 我的 pages must go through it.
const firstRunRuntime = readFileSync(join(outputRoot, 'services/first-run-entry.js'), 'utf8')
if (
  !firstRunRuntime.includes('/pages/wordbooks/index?entry=first-run')
  || !firstRunRuntime.includes('/pages/onboarding/index')
  || !firstRunRuntime.includes('navigateTo')
  || firstRunRuntime.includes('reLaunch')
) {
  failures.push('WeChat first-run coordinator does not preserve navigation history when opening onboarding or the first wordbook choice')
}
// AppShell is the only caller of the coordinator; the learning and 我的 pages reach it through AppShell
// and must never open the first wordbook choice themselves.
const appShellRuntime = readFileSync(join(outputRoot, 'components/ctxa/AppShell.js'), 'utf8')
if (!appShellRuntime.includes('first-run-entry.js'))
  failures.push('WeChat AppShell does not route first-run entry through the first-run coordinator')
for (const [page, runtime] of [['learning', learningRuntime], ['profile', profileRuntime]]) {
  if (!runtime.includes('components/ctxa/AppShell.js') || runtime.includes('/pages/wordbooks/index?entry=first-run'))
    failures.push(`WeChat ${page} page opens the first wordbook choice outside the first-run coordinator`)
}
if (
  // #174: empty and failed reads draw the shelf in the cover stage; login keeps the cover placeholder.
  !wordbooksWxml.includes('wordbook-empty-cover')
  || !wordbooksWxml.includes('wordbook-carousel-stage')
  || !wordbooksWxml.includes('empty-illustration')
  || !wordbooksWxml.includes('重新载入')
  || !wordbooksWxml.includes('登录后可选择学习词本。')
  || !wordbooksRuntime.includes('词本还在准备中')
) {
  failures.push('WeChat wordbook empty state does not preserve the cover-stage layout')
}
if (
  // ADR 0042: the login card sits in the fan area; #174: empty and failed reads draw the fan of blank cards.
  !learningWxml.includes('learning-fan')
  || !learningWxml.includes('empty-illustration')
  || !learningWxml.includes('重新加载')
  || !learningWxml.includes('登录后可查看并开始学习。')
  || !learningRuntime.includes('词本还在准备中')
) {
  failures.push('WeChat learning fallback does not preserve the learning-card layout')
}
if (!savedWxml.includes('saved-list') || !savedWxml.includes('登录后可查看收藏的单词。'))
  failures.push('WeChat saved unauthenticated state does not preserve the saved-list surface')
if (!wordbooksRuntime.includes('first-run') || !wordbooksRuntime.includes('profile'))
  failures.push('WeChat wordbook page does not preserve a return route for automatic or profile entry')
const rootOutput = readFileSync(join(outputRoot, 'pages/index.wxml'), 'utf8')
if (/当前仍显示最近一次可用数据|当前显示上次加载的内容|上次保存的数据/.test(`${rootOutput}${accountOutput}`))
  failures.push('root output still contains persistent stale-data warnings')

if (/短信验证码|手机号登录/.test(accountOutput))
  failures.push('mini-program account output contains a removed P0 account capability')

if (failures.length) {
  throw new Error(`WeChat generated output checks failed:\n${failures.map(item => `- ${item}`).join('\n')}`)
}

console.log(`Checked ${wxmlFiles.length} WXML files and ${runtimeFiles.length} runtime files.`)
console.log(`BottomSheet ${bottomSheetWxs}: direct touch bindings, page references, view-layer movement and Vue close bridge passed.`)
