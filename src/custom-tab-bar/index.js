/* global Component, getCurrentPages */

const navigation = require('./navigation.generated.js')

const paths = navigation.map(item => item.path.slice(1))
const labels = navigation.map(item => item.label)
const icons = navigation.map(item => item.icon)
// Keep in sync with the selection pop in index.wxss.
const SELECTION_DURATION_MS = 320
// Keep in sync with the collapse animations in index.wxss.
const COLLAPSE_DURATION_MS = 280
// WeChat keeps a separate native bar instance for every cached tab page.
const instances = new Set()

function prepareCachedBars(source, selected) {
  for (const bar of instances) {
    if (bar !== source)
      bar.setData({ selected, selectionAnimating: false })
  }
}

function resolvedTheme() {
  const preference = wx.getStorageSync('ctxa.preferences.v1')
  if (preference && (preference.theme === 'light' || preference.theme === 'dark'))
    return preference.theme
  return wx.getAppBaseInfo().theme === 'dark' ? 'dark' : 'light'
}

function itemsFor(theme) {
  return paths.map((pagePath, index) => ({
    pagePath,
    text: labels[index],
    iconPath: `/static/tabbar/${icons[index]}-${theme}.png`,
    selectedIconPath: `/static/tabbar/${icons[index]}-fill-${theme}.png`,
  }))
}

function currentIndex() {
  const pages = getCurrentPages()
  const route = pages[pages.length - 1]?.route
  const selected = paths.indexOf(route)
  return selected < 0 ? 1 : selected
}

const initialTheme = resolvedTheme()
// The page shell reveals the bar only after the global session gate resolves.
const initialHidden = true

Component({
  data: {
    selected: currentIndex(),
    selectionAnimating: false,
    // The item that plays the selection pop; only the bar that was tapped animates.
    popIndex: -1,
    theme: initialTheme,
    hidden: initialHidden,
    items: itemsFor(initialTheme),
    resumeAvailable: false,
    resumePending: false,
    // A held shortcut slot that was then confirmed empty folds back instead of jumping.
    resumeCollapsing: false,
    resumeBusy: false,
    resumeLabel: '练习进度',
    // Client ADR 0042: the centre button opens the progress drawer; it shows close while open and a
    // badge with the number of unfinished groups.
    resumeOpen: false,
    resumeCount: 0,
  },
  lifetimes: {
    attached() {
      instances.add(this)
      this.syncFromHost()
    },
    detached() {
      instances.delete(this)
      clearTimeout(this.collapseTimer)
      this.cancelSwitch(false)
    },
  },
  pageLifetimes: {
    show() {
      // A cached bar may still hold the position selected when its page last left.
      if (!this.switching) {
        this.setData({ selectionAnimating: false })
        this.syncFromHost()
      }
    },
    hide() {
      // A backgrounded page must not navigate later from its animation timer.
      if (this.pendingSwitch?.phase !== 'navigating')
        this.cancelSwitch()
    },
  },
  methods: {
    update({ selected, theme, hidden = this.data.hidden, resumeAvailable = this.data.resumeAvailable, resumePending = this.data.resumePending, resumeBusy = this.data.resumeBusy, resumeLabel = this.data.resumeLabel, resumeOpen = this.data.resumeOpen, resumeCount = this.data.resumeCount }) {
      if (hidden && this.pendingSwitch?.phase !== 'navigating')
        this.cancelSwitch()
      // Async shortcut/theme updates from the departing page must not rewind the click.
      if (this.switching)
        selected = this.data.selected
      // A cached page restores its selection without replaying the departing pop.
      const selectionAnimating = !hidden && selected === this.data.selected && this.data.selectionAnimating
      const held = this.data.resumeAvailable || this.data.resumePending
      const holds = resumeAvailable || resumePending
      const resumeCollapsing = holds ? false : (this.data.resumeCollapsing || (held && !hidden && !this.data.hidden))
      if (resumeCollapsing && !this.data.resumeCollapsing) {
        clearTimeout(this.collapseTimer)
        // The fold is a one-off; afterwards the bar is an ordinary four-item bar again.
        this.collapseTimer = setTimeout(() => this.setData({ resumeCollapsing: false }), COLLAPSE_DURATION_MS + 40)
      }
      else if (!resumeCollapsing) {
        clearTimeout(this.collapseTimer)
      }
      if (this.data.selected === selected && this.data.selectionAnimating === selectionAnimating && this.data.theme === theme && this.data.hidden === hidden && this.data.resumeAvailable === resumeAvailable && this.data.resumePending === resumePending && this.data.resumeCollapsing === resumeCollapsing && this.data.resumeBusy === resumeBusy && this.data.resumeLabel === resumeLabel && this.data.resumeOpen === resumeOpen && this.data.resumeCount === resumeCount)
        return
      this.setData({ selected, selectionAnimating, theme, hidden, resumeAvailable, resumePending, resumeCollapsing, resumeBusy, resumeLabel, resumeOpen, resumeCount, items: itemsFor(theme) })
    },
    syncFromHost() {
      // If a switchTab is still in flight, let its success/fail callback settle
      // the selection. Resetting `switching` here would strip the guard in
      // `update()` and allow a stale currentIndex() to rewind the click.
      if (this.switching)
        return
      this.update({
        selected: currentIndex(),
        theme: resolvedTheme(),
      })
    },
    cancelSwitch(restore = true) {
      const pending = this.pendingSwitch
      clearTimeout(this.selectionTimer)
      clearTimeout(this.unlockTimer)
      this.pendingSwitch = null
      this.switching = false
      if (restore && pending)
        pending.cancelExit?.()
      if (restore && pending)
        this.setData({ selected: pending.previous, selectionAnimating: false })
    },
    onSelectionAnimationEnd(event) {
      const name = event?.detail?.animationName
      if (name && name !== 'ctxa-tab-select')
        return
      this.finishSelection()
    },
    finishSelection() {
      const pending = this.pendingSwitch
      if (!pending || pending.phase !== 'moving')
        return
      clearTimeout(this.selectionTimer)
      pending.selectionDone = true
      this.setData({ selectionAnimating: false })
      this.commitSwitch()
    },
    commitSwitch() {
      const pending = this.pendingSwitch
      if (!pending || pending.phase !== 'moving' || !pending.selectionDone || !pending.exitDone)
        return
      if (this.data.hidden) {
        this.cancelSwitch()
        return
      }

      pending.phase = 'navigating'
      clearTimeout(this.selectionTimer)
      prepareCachedBars(this, pending.index)
      this.setData({ selectionAnimating: false })
      this.unlockTimer = setTimeout(() => {
        if (this.pendingSwitch === pending)
          this.cancelSwitch()
      }, 2000)
      wx.switchTab({
        url: `/${paths[pending.index]}`,
        success: () => {
          if (this.pendingSwitch === pending)
            this.cancelSwitch(false)
        },
        fail: () => {
          if (this.pendingSwitch === pending)
            this.cancelSwitch()
        },
      })
    },
    resume() {
      // While pending the page only explains the wait; it does not resume.
      if (!this.switching && !this.data.hidden && (this.data.resumeAvailable || this.data.resumePending) && !this.data.resumeBusy)
        this.onResume?.()
    },
    switchTab(event) {
      if (this.switching || this.data.resumeBusy || this.data.hidden)
        return
      const index = Number(event.currentTarget.dataset.index)
      const target = paths[index]
      if (!target || index === this.data.selected)
        return

      this.switching = true
      const pending = { index, previous: this.data.selected, phase: 'preparing', selectionDone: false, exitDone: !this.beforeSwitch }
      this.pendingSwitch = pending
      // A tap during the fold ends it at once; the pop then plays in the four-slot layout.
      clearTimeout(this.collapseTimer)
      // Arm the pop first so the old item never plays it, then select the target.
      this.setData({ selectionAnimating: true, popIndex: -1, resumeCollapsing: false }, () => {
        wx.nextTick(() => {
          if (this.pendingSwitch !== pending)
            return
          pending.phase = 'moving'
          this.setData({ selected: index, popIndex: index })
          // Prepare hidden bars during the pop, before switchTab exposes their views.
          prepareCachedBars(this, index)
          // animationend may be absent (for example, when motion is reduced).
          this.selectionTimer = setTimeout(() => this.finishSelection(), SELECTION_DURATION_MS + 80)
          if (this.beforeSwitch) {
            try {
              pending.cancelExit = this.beforeSwitch(() => {
                if (this.pendingSwitch !== pending)
                  return
                pending.exitDone = true
                this.commitSwitch()
              })
            }
            catch {
              this.cancelSwitch()
            }
          }
        })
      })
    },
  },
})
