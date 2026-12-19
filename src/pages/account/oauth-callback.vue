<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'
import CtxaButton from '@/components/ctxa/Button.vue'
import { activateLearningForAuthenticatedAccount } from '@/services/application-bootstrap'
import { useAccountStore } from '@/stores/account'
import { usePreferenceStore } from '@/stores/preferences'

definePage({ style: { navigationBarTitleText: 'QQ 授权' } })

const account = useAccountStore()
const preferences = usePreferenceStore()
const status = ref<'loading' | 'error'>('loading')
const errorMessage = ref('')

onLoad(async (query) => {
  try {
    await account.initialize()
    const result = await account.completeQqOAuthCallback(
      typeof query?.handoffCode === 'string' ? query.handoffCode : undefined,
    )
    if (result.type === 'session') {
      await activateLearningForAuthenticatedAccount()
      uni.reLaunch({ url: '/pages/index' })
      return
    }
    if (result.type === 'closure-reauth')
      await account.finishQqClosureRequest(result.closureReauthToken)
    uni.redirectTo({ url: '/pages/account/index' })
  }
  catch (error) {
    status.value = 'error'
    errorMessage.value = error instanceof Error ? error.message : 'QQ 授权结果无法确认，请重新登录。'
  }
})

function retry() {
  void account.startQqOAuth()
}
</script>

<template>
  <view class="min-h-screen flex items-center justify-center bg-ctxa-canvas px-ctxa-6 text-ctxa-ink" :class="`ctxa-theme-${preferences.resolvedTheme.value}`">
    <view class="max-w-[440px] w-full rounded-ctxa-xl bg-ctxa-surface p-ctxa-6 text-center shadow-ctxa-card">
      <template v-if="status === 'loading'">
        <text class="block text-[19px] font-700">
          正在确认 QQ 授权
        </text>
        <text class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-7">
          一次性授权码会在兑换后立即从地址栏移除。
        </text>
      </template>
      <template v-else>
        <text class="block text-[19px] font-700">
          QQ 授权没有完成
        </text>
        <text class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-7">
          {{ errorMessage }}
        </text>
        <CtxaButton class="mt-ctxa-5" @click="retry">
          重新授权
        </CtxaButton>
      </template>
    </view>
  </view>
</template>
