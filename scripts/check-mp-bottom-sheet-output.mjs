import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'

/** Check the emitted WXML and execute its WXS plus the emitted Vue close bridge. */
export async function checkBottomSheetOutput(outputRoot) {
  const templatePath = join(outputRoot, 'components/ctxa/BottomSheet.wxml')
  const template = readFileSync(templatePath, 'utf8')
  const wxsBlock = [...template.matchAll(/<wxs\s([^>]+)(?:\/>|>([\s\S]*?)<\/wxs>)/g)]
    .find(match => match[1].includes('module="sheetDrag"'))
  assert(wxsBlock, 'BottomSheet output is missing its sheetDrag WXS module')
  const externalSource = wxsBlock[1].match(/\bsrc="([^"]+)"/)
  const gestureCode = externalSource
    ? readFileSync(join(dirname(templatePath), externalSource[1]), 'utf8')
    : wxsBlock[2]
  assert(gestureCode, 'BottomSheet WXS module is empty')

  // A generated WXS file alone is insufficient: Vue wrappers cannot execute WXS.
  const handle = template.match(/<view\s[^>]*class="[^"]*\bctxa-sheet__handle\b[^>]*>/)?.[0]
  assert(handle, 'BottomSheet output is missing its gesture handle')
  assert(handle.includes('data-drag-settings='), 'gesture handle is missing its settings fallback')
  for (const [event, handler] of [
    ['bindtouchstart', 'touchstart'],
    ['catchtouchmove', 'touchmove'],
    ['bindtouchend', 'touchend'],
    ['bindtouchcancel', 'touchcancel'],
  ]) {
    assert(handle.includes(`${event}="{{sheetDrag.${handler}}}"`), `${event} does not point directly to WXS`)
  }
  assert(template.includes('change:drag-settings="{{sheetDrag.configure}}"'), 'WXS settings observer is not wired')
  assert(template.includes('<slot'), 'BottomSheet no longer exposes its body slot')

  // Confirm all four page trees actually reference the shared component.
  for (const [from, target] of [
    ['pages/account/index', 'BottomSheet'],
    ['pages/saved/index', 'BottomSheet'],
    ['pages/profile/index', 'BottomSheet'],
    ['pages/today/index', 'DailyGoalSheet'],
    ['components/ctxa/DailyGoalSheet', 'BottomSheet'],
  ]) {
    const configPath = join(outputRoot, `${from}.json`)
    const config = JSON.parse(readFileSync(configPath, 'utf8'))
    const reference = Object.values(config.usingComponents || {}).find(path => path.endsWith(`/${target}`))
    assert(reference, `${from} does not reference ${target}`)
    const resolved = reference.startsWith('/')
      ? join(outputRoot, reference.slice(1))
      : join(dirname(configPath), reference)
    assert(existsSync(`${resolved}.wxml`), `${from} references missing ${target} output`)
  }

  // Load the real emitted component, retaining its WXS-call registration and setup.
  // The small Vue/host stand-ins exercise the bridge without pretending to be a device.
  let component
  let exposed
  const timers = []
  const emitted = []
  const props = { open: true, dragDisabled: false, title: 'Probe' }
  const vendor = {
    defineComponent: options => options,
    _export_sfc: options => options,
    ref: value => ({ value }),
    computed: read => ({ get value() { return read() } }),
    watch: (read, notify, options) => {
      if (options?.immediate)
        notify(read())
    },
    onUnmounted: () => {},
    nextTick: () => Promise.resolve(),
    nextTick$1: () => Promise.resolve(),
  }
  runInNewContext(readFileSync(join(outputRoot, 'components/ctxa/BottomSheet.js'), 'utf8'), {
    require: (path) => {
      if (path.endsWith('/vendor.js'))
        return vendor
      if (path.endsWith('/useNativeTabBar.js'))
        return { useNativeTabBarOverlay: () => {} }
      if (path.endsWith('/useBadgeCelebrations.js'))
        return { useBadgeCelebrationBlocker: () => {} }
      if (path.endsWith('/preferences.js'))
        return { usePreferenceStore: () => ({ resolvedTheme: { value: 'light' } }) }
      throw new Error(`Unexpected BottomSheet runtime import: ${path}`)
    },
    wx: { createComponent: value => component = value },
    setTimeout: (callback, duration) => {
      timers.push({ callback, duration })
      return timers.length
    },
    clearTimeout: () => {},
  }, { timeout: 1000 })
  assert(component.wxsCallMethods?.includes('onDragDismiss'), 'native component does not register the WXS close callback')
  component.setup(props, {
    expose: value => exposed = value,
    emit: (name) => {
      emitted.push(name)
      props.open = false
    },
  })
  assert.equal(typeof exposed.onDragDismiss, 'function', 'Vue setup does not expose the WXS close callback')

  const wxsModule = { exports: {} }
  // Native WXS has ES5 global parsers; modern Number.parseFloat is unavailable.
  runInNewContext(`Number.parseFloat = undefined; Number.parseInt = undefined;\n${gestureCode}`, { module: wxsModule }, { timeout: 1000 })
  const gesture = wxsModule.exports
  const state = {}
  const sheetStyle = {}
  const scrimStyle = {}
  const bridgeCalls = []
  const owner = {
    getState: () => state,
    selectComponent: selector => ({
      getComputedStyle: () => ({ height: '320px', transform: 'none' }),
      setStyle: value => Object.assign(selector === '.ctxa-sheet' ? sheetStyle : scrimStyle, value),
    }),
    callMethod: (name, payload) => {
      bridgeCalls.push(name)
      exposed[name](payload)
    },
  }
  const touch = (y, timeStamp) => ({
    timeStamp,
    touches: [{ identifier: 1, pageX: 0, pageY: y }],
    changedTouches: [{ identifier: 1, pageX: 0, pageY: y }],
  })
  gesture.configure({ session: 1, disabled: false, reducedMotion: false }, null, owner)
  gesture.touchstart(touch(0, 0), owner)
  gesture.touchmove(touch(30, 200), owner)
  assert.equal(sheetStyle.transform, 'translate3d(0, 30px, 0)', 'built WXS does not follow the touch')
  assert.equal(bridgeCalls.length, 0, 'built WXS sends per-move work to Vue')
  gesture.touchend(touch(30, 220), owner)
  assert.equal(sheetStyle.transform, 'translate3d(0, 0, 0)', 'built WXS does not return a short pull')
  assert.equal(timers.length, 0, 'short pull requests dismissal')
  gesture.touchstart(touch(0, 300), owner)
  gesture.touchmove(touch(100, 600), owner)
  gesture.touchend(touch(100, 620), owner)
  assert.equal(sheetStyle.transform, 'translate3d(0, 100%, 0)', 'built WXS does not slide out on dismissal')
  assert.equal(scrimStyle.opacity, 0)
  assert.deepEqual(bridgeCalls, ['onDragDismiss'])
  assert.equal(timers.length, 1, 'WXS callback does not reach the emitted Vue timer')
  assert.equal(timers[0].duration, 220)
  await timers[0].callback()
  assert.deepEqual(emitted, ['close'], 'emitted Vue bridge does not request parent close')

  return externalSource ? 'external WXS' : 'inline WXS'
}
