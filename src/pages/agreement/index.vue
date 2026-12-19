<script setup lang="ts">
import type { UserAgreementDocument } from '@/types/account'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false, style: { navigationBarTitleText: '用户服务协议' } })

const pageCanvasStyle = usePageCanvas()
const account = useAccountStore()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

const agreement = ref<UserAgreementDocument | null>(account.userAgreementDocument.value as UserAgreementDocument | null)
const loading = ref(false)
const failed = ref(false)

const effectiveDate = computed(() => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(agreement.value?.effectiveDate ?? '')
  return match ? `${match[1]} 年 ${Number(match[2])} 月 ${Number(match[3])} 日` : ''
})

async function load() {
  if (loading.value)
    return
  loading.value = true
  failed.value = false
  try {
    agreement.value = await account.loadUserAgreement() as UserAgreementDocument
  }
  catch {
    // Keep text already shown; only an empty page reports the failure.
    failed.value = !agreement.value
  }
  finally {
    loading.value = false
  }
}

onLoad(() => void load())
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :agreement-gate-exempt="true" :header-scrolled="headerScrolled">
    <view class="w-full flex flex-1 flex-col px-ctxa-4 pb-ctxa-8 pt-ctxa-4">
      <CtxaStatusTitle :title="agreement?.title ?? '用户服务协议'" />
      <template v-if="agreement">
        <view class="ctxa-content-reveal">
          <text class="mt-ctxa-2 block text-[14px] text-ctxa-ink-tertiary leading-[1.55]">
            生效日期：{{ effectiveDate }}
          </text>
          <view class="mt-ctxa-4 flex flex-col gap-ctxa-3 text-[16px] text-ctxa-ink-secondary leading-[1.7]">
            <text v-for="(paragraph, index) in agreement.preamble" :key="index" class="block">
              {{ paragraph }}
            </text>
          </view>
          <view v-for="section in agreement.sections" :key="section.title" class="mt-ctxa-6">
            <text class="block text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
              {{ section.title }}
            </text>
            <view class="mt-ctxa-2 flex flex-col gap-ctxa-3 text-[16px] text-ctxa-ink-secondary leading-[1.7]">
              <text v-for="(paragraph, index) in section.paragraphs" :key="index" class="block">
                {{ paragraph }}
              </text>
            </view>
          </view>
        </view>
      </template>
      <view v-else-if="failed" class="mt-ctxa-6 flex flex-col gap-ctxa-3" role="alert">
        <text class="text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          协议暂时无法加载，请检查网络后重试。
        </text>
        <CtxaButton variant="quiet" :loading="loading" @click="load">
          重新载入
        </CtxaButton>
      </view>
      <view v-else class="mt-ctxa-2" aria-label="协议加载中" role="status">
        <view class="h-[14px] w-[132px] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
        <view v-for="block in 3" :key="block" class="mt-ctxa-6 flex flex-col gap-ctxa-2" aria-hidden="true">
          <view class="h-[17px] w-[128px] rounded-ctxa-xs bg-ctxa-surface-strong" />
          <view class="h-[16px] w-full rounded-ctxa-xs bg-ctxa-surface-strong" />
          <view class="h-[16px] w-full rounded-ctxa-xs bg-ctxa-surface-strong" />
          <view class="h-[16px] w-[64%] rounded-ctxa-xs bg-ctxa-surface-strong" />
        </view>
      </view>
    </view>
  </CtxaAppShell>
</template>
