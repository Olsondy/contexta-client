<script setup lang="ts">
import { computed } from 'vue'
import { accountRuntimeConfig } from '@/config/account-runtime'

const props = withDefaults(defineProps<{
  back?: boolean
  scrolled?: boolean
}>(), {
  back: false,
  scrolled: false,
})

const emit = defineEmits<{
  back: []
}>()

const envBadge = computed<string | null>(() => {
  if (accountRuntimeConfig.mockProviderEnabled)
    return 'MOCK'
  if (import.meta.env.DEV)
    return 'dev'
  return null
})
</script>

<template>
  <view
    class="app-header"
    :class="{ 'app-header--scrolled': props.scrolled }"
    role="banner"
  >
    <view class="app-header__bar">
      <view class="app-header__logo">
        <view
          v-if="props.back"
          class="app-header__back"
          role="button"
          tabindex="0"
          aria-label="返回上一页"
          @tap="emit('back')"
        >
          <view class="i-hugeicons-arrow-left-02" aria-hidden="true" />
        </view>
        <CtxaBrandMark v-else />
      </view>

      <view class="app-header__brand-group">
        <text class="app-header__brand" aria-label="Contexta，语境助手">
          Contexta
        </text>
        <text
          v-if="envBadge"
          class="app-header__env-badge"
          :aria-label="envBadge === 'MOCK' ? 'Mock 数据模式已启用' : '开发环境已启用'"
        >
          {{ envBadge }}
        </text>
      </view>

      <view class="app-header__host-reserve" aria-hidden="true" />
    </view>
  </view>
</template>

<style scoped>
.app-header {
  position: fixed;
  z-index: 30;
  top: var(--ctxa-app-header-top);
  left: 50%;
  width: min(100%, 440px);
  height: var(--ctxa-app-header-bar-height);
  padding: 0 var(--ctxa-space-4);
  transform: translateX(-50%);
}

.app-header::before {
  position: absolute;
  z-index: 0;
  top: calc(0px - var(--ctxa-app-header-top));
  left: 0;
  width: 100%;
  height: calc(var(--ctxa-app-header-space) + var(--ctxa-header-fade-space));
  /* A fading tint remains usable when masked backdrop filtering is unavailable. */
  background: linear-gradient(180deg, var(--ctxa-header-surface) 45%, transparent 100%);
  content: '';
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
}

@supports ((-webkit-mask-image: linear-gradient(#000, transparent)) or (mask-image: linear-gradient(#000, transparent))) {
  .app-header::before {
    background: var(--ctxa-header-surface);
    -webkit-backdrop-filter: blur(var(--ctxa-header-blur));
    backdrop-filter: blur(var(--ctxa-header-blur));
    -webkit-mask-image: var(--ctxa-header-fade-mask);
    mask-image: var(--ctxa-header-fade-mask);
  }
}

.app-header--scrolled::before {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .app-header::before {
    transition: none;
  }
}

.app-header__bar {
  position: relative;
  z-index: 1;
  display: grid;
  width: 100%;
  height: 100%;
  grid-template-columns: var(--ctxa-app-header-side-width) minmax(0, 1fr) var(--ctxa-app-header-side-width);
  grid-template-rows: 100%;
  align-items: center;
}

.app-header__logo {
  display: flex;
  height: 100%;
  min-width: 44px;
  min-height: 0;
  align-items: center;
  justify-content: flex-start;
}

.app-header__back {
  display: flex;
  width: 44px;
  height: 44px;
  align-items: center;
  justify-content: flex-start;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ctxa-ink-secondary);
  cursor: pointer;
  font-size: 22px;
  transition: color 180ms ease, transform 180ms var(--ctxa-ease);
}

.app-header__back:active {
  color: var(--ctxa-ink);
  transform: translateX(-2px);
}

.app-header__back:focus-visible {
  border-radius: var(--ctxa-radius-sm);
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 0;
}

.app-header__brand-group {
  position: relative;
  display: inline-flex;
  justify-self: center;
  align-items: center;
  height: 100%;
}

.app-header__brand {
  overflow: hidden;
  color: var(--ctxa-header-ink);
  font-family: var(--ctxa-font-brand);
  font-size: var(--ctxa-brand-title-size);
  font-weight: 700;
  letter-spacing: var(--ctxa-brand-title-tracking);
  line-height: 1;
  text-align: center;
  text-indent: var(--ctxa-brand-title-tracking);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-header__env-badge {
  position: absolute;
  left: calc(100% + 3px);
  top: 50%;
  display: inline-flex;
  height: 16px;
  align-items: center;
  padding: 0 4px;
  border: 1px solid var(--ctxa-line-strong);
  border-radius: var(--ctxa-radius-round);
  background: var(--ctxa-surface-muted);
  color: var(--ctxa-ink-tertiary);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1;
  transform: translateY(-8px);
  white-space: nowrap;
}

.app-header__host-reserve {
  width: 100%;
  height: 100%;
}

/* #ifdef H5 */
@media (min-width: 481px) {
  .app-header {
    top: 30px;
  }

  .app-header::before {
    border-radius: var(--ctxa-radius-xl) var(--ctxa-radius-xl) 0 0;
  }

  .app-header--scrolled {
    top: calc(10px + env(safe-area-inset-top));
  }

  .app-header--scrolled::before {
    top: calc(-10px - env(safe-area-inset-top));
    border-radius: 0;
  }
}
/* #endif */
</style>
