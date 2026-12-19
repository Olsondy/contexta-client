<script setup lang="ts">
/** Blocking consent to the current User Agreement (ADR 0041); only 同意 or 不同意并退出 closes it. */
const props = defineProps<{
  open: boolean
  /** `first` for an account that never agreed, `updated` after a revision. */
  kind: 'first' | 'updated'
  submitting: boolean
  declining: boolean
  error: string
  /**
   * WeChat still needs consent to the Privacy Guideline: 同意 becomes the host agreement button,
   * so one tap covers both documents and privacy APIs (copy, avatar, nickname) do not ask again.
   */
  needsPrivacy: boolean
}>()

const emit = defineEmits<{
  agree: []
  decline: []
  readAgreement: []
  readPrivacy: []
}>()

const title = computed(() => props.kind === 'first' ? '欢迎使用 Contexta' : '用户服务协议已更新')
const description = computed(() => props.kind === 'first'
  ? '开始学习前，请阅读并同意以下协议。'
  : props.needsPrivacy
    ? '我们更新了《用户服务协议》，请阅读后确认，并同意《隐私保护指引》。'
    : '我们更新了《用户服务协议》，请阅读后确认。')
const busy = computed(() => props.submitting || props.declining)
</script>

<template>
  <CtxaDialog
    :open="open"
    :title="title"
    dialog-role="alertdialog"
    :dismissible="false"
    placement="bottom"
    :scrim="false"
    :block-badge-celebrations="true"
  >
    <text class="block text-[23px] text-ctxa-ink font-700 leading-[1.3] tracking-[-0.03em]">
      {{ title }}
    </text>
    <text class="mt-ctxa-3 block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
      {{ description }}
    </text>
    <view class="mt-ctxa-2 flex flex-wrap items-center text-[16px] text-ctxa-accent-strong leading-[1.55]">
      <view class="min-h-[44px] flex items-center pr-ctxa-3" role="link" tabindex="0" aria-label="阅读用户服务协议" @tap="emit('readAgreement')">
        《用户服务协议》
      </view>
      <!-- #ifdef MP-WEIXIN -->
      <view class="min-h-[44px] flex items-center" role="link" tabindex="0" aria-label="阅读隐私保护指引" @tap="emit('readPrivacy')">
        《隐私保护指引》
      </view>
      <!-- #endif -->
    </view>
    <text v-if="error" class="mt-ctxa-2 block text-[16px] text-ctxa-negative leading-[1.55]" role="alert">
      {{ error }}
    </text>
    <view class="grid grid-cols-2 mt-ctxa-5 gap-ctxa-3">
      <CtxaButton variant="secondary" :disabled="busy" :loading="declining" @click="emit('decline')">
        不同意并退出
      </CtxaButton>
      <CtxaButton
        v-if="needsPrivacy"
        open-type="agreePrivacyAuthorization"
        :disabled="busy"
        :loading="submitting"
        @agree-privacy-authorization="emit('agree')"
      >
        同意
      </CtxaButton>
      <CtxaButton v-else :disabled="busy" :loading="submitting" @click="emit('agree')">
        同意
      </CtxaButton>
    </view>
  </CtxaDialog>
</template>
