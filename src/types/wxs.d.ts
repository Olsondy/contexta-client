import 'vue'

// uni-app injects named WXS custom blocks into the template context at runtime.
declare module 'vue' {
  interface ComponentCustomProperties {
    sheetDrag: {
      configure: (settings: unknown) => void
      touchstart: (event: unknown) => boolean
      touchmove: (event: unknown) => boolean
      touchend: (event: unknown) => boolean
      touchcancel: (event: unknown) => boolean
    }
    fanDrag: {
      touchstart: (event: unknown) => boolean
      touchmove: (event: unknown) => boolean
      touchend: (event: unknown) => boolean
      touchcancel: (event: unknown) => boolean
    }
    wbd: {
      move: (motion: unknown, previous: unknown, owner: unknown) => void
      scroll: (event: unknown) => boolean
    }
    practiceHeader: {
      configure: (geo: unknown, previous: unknown, owner: unknown) => void
      scroll: (event: unknown) => boolean
      touchstart: (event: unknown) => boolean
      touchend: (event: unknown) => boolean
    }
    detailDrag: {
      touchstart: (event: unknown) => boolean
      touchmove: (event: unknown) => boolean
      touchend: (event: unknown) => boolean
      touchcancel: (event: unknown) => boolean
    }
  }
}
