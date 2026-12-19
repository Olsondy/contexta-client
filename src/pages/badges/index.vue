<script setup lang="ts">
import type { BadgeGalleryItem } from '@/domain/growth-badges'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { usePageEntranceMotion } from '@/composables/usePageEntranceMotion'
import { useLearningData } from '@/data/learning'
import { describeBadgeGallery } from '@/domain/growth-badges'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false, style: { navigationBarTitleText: '我的勋章' } })

const pageCanvasStyle = usePageCanvas()

const account = useAccountStore()
const learning = useLearningData()
const snapshot = useLearningSnapshot(learning)
const loginRequired = computed(() => !account.isAuthenticated.value)
const owner = ref<string | null>(!loginRequired.value && snapshot.value.growthReady ? account.currentAccount.value?.id ?? null : null)
const loading = ref(false)
const error = ref('')
const items = computed(() => describeBadgeGallery(
  !loginRequired.value && owner.value === account.currentAccount.value?.id ? snapshot.value.growth ?? null : null,
))
const count = computed(() => items.value?.filter(item => item.earned).length ?? null)
const selectedId = ref<string | null>(null)
const selected = computed(() => items.value?.find(item => item.id === selectedId.value) ?? null)
const detailOpen = ref(false)
const detailHeight = Math.max(220, Math.min(440, uni.getWindowInfo().windowHeight - 200))
const { pageEntering } = usePageEntranceMotion()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))
let generation = 0
let pending: Promise<void> | undefined

watch(() => [account.currentAccount.value?.id, loginRequired.value], () => {
  generation++
  pending = undefined
  owner.value = null
  selectedId.value = null
  detailOpen.value = false
  error.value = ''
  loading.value = false
  if (!loginRequired.value)
    void load()
}, { flush: 'sync' })

function load(force = false) {
  if (pending)
    return pending
  const version = generation
  const request = (async () => {
    loading.value = true
    error.value = ''
    try {
      await bootstrapApplication({ force })
      if (version !== generation || loginRequired.value)
        return
      const accountId = account.currentAccount.value?.id
      await learning.loadGrowth()
      if (version === generation && accountId === account.currentAccount.value?.id)
        owner.value = accountId ?? null
    }
    catch {
      if (version === generation)
        error.value = '勋章暂时无法加载，请稍后重试。'
    }
    finally {
      if (version === generation) {
        loading.value = false
        pending = undefined
      }
    }
  })()
  pending = request
  return request
}

function inspect(item: BadgeGalleryItem) {
  selectedId.value = item.id
  detailOpen.value = true
}

onLoad(() => void load())
onShow(() => void load())
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :header-scrolled="headerScrolled">
    <view
      class="w-full flex flex-1 flex-col px-ctxa-4 pb-ctxa-6 pt-ctxa-4"
      data-page-motion
      :data-animation-controller="pageEntering ? 'true' : 'false'"
    >
      <view data-animate style="--stagger: 0">
        <CtxaStatusTitle title="我的勋章">
          <template #aside>
            <text v-if="count !== null" class="text-[14px] text-ctxa-ink-secondary tabular-nums">
              {{ count }} / {{ items?.length }} 枚
            </text>
            <view v-else-if="!loginRequired" class="h-[14px] w-[64px] rounded-ctxa-xs bg-ctxa-surface-strong" aria-label="勋章数量加载中" />
          </template>
        </CtxaStatusTitle>
      </view>

      <view v-if="loginRequired" class="mt-ctxa-6 py-ctxa-6 text-center text-[16px] text-ctxa-ink-secondary">
        登录后查看你的勋章。
      </view>
      <template v-else>
        <view data-animate style="--stagger: 1">
          <view v-if="items?.length" class="ctxa-content-reveal grid grid-cols-2 mt-ctxa-6 gap-x-ctxa-3 gap-y-ctxa-6">
            <view
              v-for="item in items"
              :key="item.id"
              class="badge-gallery-item min-w-0 flex flex-col items-center rounded-ctxa-md px-ctxa-2 py-ctxa-3 text-center"
              role="button"
              tabindex="0"
              :aria-label="`${item.name}，${item.earned ? `${item.date}已获得` : '未获得'}，查看详情`"
              @tap="inspect(item)"
            >
              <CtxaBadgeArt :src="item.artworkUrl" :earned="item.earned" :size="128" lazy-load retryable />
              <text class="mt-ctxa-3 w-full break-words text-[18px] text-ctxa-ink font-700 leading-[1.4]">
                {{ item.name }}
              </text>
              <view class="mt-ctxa-1 flex items-center gap-ctxa-1 text-[14px] text-ctxa-ink-secondary">
                <view v-if="item.earned" class="i-hugeicons-tick-02 h-[16px] w-[16px] text-ctxa-positive" aria-hidden="true" />
                <text>{{ item.earned ? (item.date || '已获得') : '未获得' }}</text>
              </view>
            </view>
          </view>
          <view v-else-if="items" class="mt-ctxa-6 py-ctxa-6 text-center text-[16px] text-ctxa-ink-secondary" role="status">
            还没有可展示的勋章。
          </view>
          <view v-else-if="error" class="mt-ctxa-6 flex flex-col gap-ctxa-3" role="alert">
            <text class="text-[16px] text-ctxa-ink-secondary">
              {{ error }}
            </text>
            <CtxaButton variant="quiet" :loading="loading" @click="load(true)">
              重新载入
            </CtxaButton>
          </view>
          <view v-else class="grid grid-cols-2 mt-ctxa-6 gap-x-ctxa-3 gap-y-ctxa-6" aria-label="勋章加载中">
            <view v-for="index in 4" :key="index" class="flex flex-col items-center px-ctxa-2 py-ctxa-3" aria-hidden="true">
              <view class="h-[128px] w-[128px] rounded-ctxa-md bg-ctxa-surface-muted" />
              <view class="mt-ctxa-3 h-[26px] w-[80%] rounded-ctxa-xs bg-ctxa-surface-strong" />
              <view class="mt-ctxa-1 h-[20px] w-[84px] rounded-ctxa-xs bg-ctxa-surface-strong" />
            </view>
          </view>
          <view v-if="error && items" class="mt-ctxa-4 flex flex-col gap-ctxa-3" role="status">
            <text class="text-[16px] text-ctxa-ink-secondary">
              暂时无法更新，已保留上次的勋章。
            </text>
            <CtxaButton variant="quiet" :loading="loading" @click="load(true)">
              重新载入
            </CtxaButton>
          </view>
        </view>
      </template>
    </view>

    <CtxaDialog :open="detailOpen && Boolean(selected) && !loginRequired" :title="selected?.name ?? '勋章详情'" @close="detailOpen = false">
      <scroll-view v-if="selected" scroll-y :style="{ height: `${detailHeight}px` }">
        <view class="flex flex-col items-center pt-ctxa-5 text-center">
          <CtxaBadgeArt :src="selected.artworkUrl" :earned="selected.earned" :size="200" retryable />
          <text class="mt-ctxa-4 w-full break-words text-[28px] text-ctxa-ink font-700 leading-[1.4]">
            {{ selected.name }}
          </text>
          <view class="mt-ctxa-2 flex items-center gap-ctxa-1 text-[14px] text-ctxa-ink-secondary">
            <view v-if="selected.earned" class="i-hugeicons-tick-02 h-[16px] w-[16px] text-ctxa-positive" aria-hidden="true" />
            <text>{{ selected.material === 'gold' ? '金色勋章' : '银色勋章' }} · {{ selected.earned ? (selected.date ? `${selected.date}获得` : '已获得') : '未获得' }}</text>
          </view>
          <text class="mt-ctxa-4 w-full break-words text-[16px] text-ctxa-ink-secondary leading-[1.65]">
            {{ selected.description }}
          </text>
        </view>
      </scroll-view>
      <view class="mt-ctxa-6">
        <CtxaButton @click="detailOpen = false">
          知道了
        </CtxaButton>
      </view>
    </CtxaDialog>
  </CtxaAppShell>
</template>

<style scoped>
.badge-gallery-item:active { background: var(--ctxa-surface-muted); }
/* #ifdef H5 */
.badge-gallery-item:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: 3px;
}
/* #endif */
</style>
