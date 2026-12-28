<script setup lang="ts">
import type { RedemptionFailureReason, WordbookEntitlement } from '@/domain/entitlements'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useBadgeCelebrations } from '@/composables/useBadgeCelebrations'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useLearningData } from '@/data/learning'
import {
  describeEntitlements,
  entitlementName,
  entitlementTerm,
  formatRedemptionCode,
  normalizeRedemptionCode,
  REDEMPTION_CODE_LENGTH,
  RedemptionError,
} from '@/domain/entitlements'
import { isTrialOnly } from '@/domain/wordbook-access'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { useAccountStore } from '@/stores/account'

// 兑换码 (Client ADR 0043 §3): reached from the "已有兑换码？去兑换" link of the purchase page. It says
// where codes come from and what an entitlement unlocks; it never shows prices or contact details.
definePage({ layout: false, style: { navigationBarTitleText: '兑换码' } })

const pageCanvasStyle = usePageCanvas()
const account = useAccountStore()
const learning = useLearningData()
const medals = useBadgeCelebrations()
const snapshot = useLearningSnapshot(learning)
const openLogin = useLoginEntry()
const loginRequired = computed(() => !account.isAuthenticated.value)
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

const wordbookId = ref('')
const code = ref('')
const redeeming = ref(false)
const message = ref<{ tone: 'error' | 'info', text: string } | null>(null)
const entitlements = ref<WordbookEntitlement[] | null>(null)
const entitlementsFailed = ref(false)
const redeemed = ref<WordbookEntitlement | null>(null)
const sheetOpen = ref(false)
// One key per code: a retry after a lost response replays the first redemption instead of a second one.
let attempt: { code: string, key: string } | null = null

const complete = computed(() => normalizeRedemptionCode(code.value).length === REDEMPTION_CODE_LENGTH)
const rows = computed(() => describeEntitlements(entitlements.value ?? []))
const wordbook = computed(() => snapshot.value.wordbooks.find(item => item.id === wordbookId.value) ?? null)
const lockedCount = computed(() => {
  const book = wordbook.value
  return book && isTrialOnly(book) ? Math.max(0, book.vocabularyTotal - (book.trialWordCount ?? 0)) : null
})
const trialCount = computed(() => wordbook.value?.trialWordCount ?? null)

const FAILURE_MESSAGES: Record<RedemptionFailureReason, { tone: 'error' | 'info', text: string }> = {
  invalid: { tone: 'error', text: '兑换码无效，请检查后重新输入。' },
  expired: { tone: 'error', text: '这个兑换码已过期。' },
  owned: { tone: 'info', text: '你已永久拥有这项权益，这个兑换码未被使用。' },
  limited: { tone: 'error', text: '尝试次数过多，请 1 小时后再试。' },
}

const successText = computed(() => {
  const item = redeemed.value
  if (!item)
    return ''
  return item.scope.type === 'allPaid'
    ? '会员有效期内，可以学习全部付费词本的所有词。'
    : `现在可以学习「${item.scope.wordbookTitle}」的全部词。`
})
const successTerm = computed(() => {
  const item = redeemed.value
  if (!item)
    return ''
  return item.durationDays ? `${item.durationDays} 天 · ${entitlementTerm(item)}` : entitlementTerm(item)
})

function onInput(event: { detail: { value: string } }) {
  code.value = formatRedemptionCode(event.detail.value)
  message.value = null
  return code.value
}

function clearCode() {
  code.value = ''
  message.value = null
}

async function loadEntitlements() {
  if (loginRequired.value)
    return
  entitlementsFailed.value = false
  try {
    await bootstrapApplication()
    entitlements.value = await learning.listEntitlements()
  }
  catch {
    // The list is secondary here; redemption still works without it.
    entitlementsFailed.value = entitlements.value === null
  }
}

async function redeem() {
  if (!complete.value || redeeming.value)
    return
  const normalized = normalizeRedemptionCode(code.value)
  if (attempt?.code !== normalized)
    attempt = { code: normalized, key: createKey() }
  redeeming.value = true
  message.value = null
  try {
    await bootstrapApplication()
    const owner = medals.getAccountId()
    const redemption = await learning.redeemEntitlementCode({ code: normalized, idempotencyKey: attempt.key })
    redeemed.value = redemption.entitlement
    attempt = null
    sheetOpen.value = true
    // A medal such as the first yearly membership follows the success sheet, here or on the next page.
    medals.celebrateGrant(owner, redemption.badgesGranted)
    void loadEntitlements()
  }
  catch (error) {
    message.value = error instanceof RedemptionError
      ? FAILURE_MESSAGES[error.reason]
      : { tone: 'error', text: '暂时无法兑换，请检查网络后重试。' }
    if (error instanceof RedemptionError)
      attempt = null
  }
  finally {
    redeeming.value = false
  }
}

function closeSheet() {
  sheetOpen.value = false
  code.value = ''
}

// The home re-reads its word list when it shows again and re-deals the current group in place.
function goLearn() {
  sheetOpen.value = false
  uni.switchTab({ url: '/pages/index' })
}

function createKey(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    return (character === 'x' ? random : (random & 3) | 8).toString(16)
  })
}

onLoad((query) => {
  wordbookId.value = typeof query?.wordbook === 'string' ? decodeURIComponent(query.wordbook) : ''
})
onShow(() => void loadEntitlements())
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :header-scrolled="headerScrolled">
    <view class="w-full flex flex-1 flex-col px-ctxa-4 pb-ctxa-8 pt-ctxa-4">
      <CtxaStatusTitle title="兑换码" />
      <template v-if="loginRequired">
        <text class="mt-ctxa-2 block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          登录后可以使用兑换码。
        </text>
        <view class="mt-ctxa-5">
          <CtxaButton @click="openLogin">
            登录
          </CtxaButton>
        </view>
      </template>
      <template v-else>
        <text class="mt-ctxa-2 block text-[15px] text-ctxa-ink-secondary leading-[1.6]">
          输入兑换码，开通对应的付费词本。
        </text>

        <view
          class="mt-ctxa-4 min-h-[60px] flex items-center gap-[10px] border-[1.5px] rounded-ctxa-md border-solid bg-ctxa-surface px-ctxa-4"
          :class="message?.tone === 'error' ? 'border-ctxa-negative' : 'border-ctxa-line'"
        >
          <input
            class="min-w-0 flex-1 text-[20px] text-ctxa-ink font-700 tracking-[0.08em]"
            type="text"
            :value="code"
            :maxlength="REDEMPTION_CODE_LENGTH + 2"
            placeholder="请输入 12 位兑换码"
            placeholder-class="redeem-field__placeholder"
            :disabled="redeeming"
            confirm-type="done"
            aria-label="兑换码"
            @input="onInput"
            @confirm="redeem"
          >
          <view
            v-if="code"
            class="h-[28px] w-[28px] flex flex-none items-center justify-center rounded-full bg-ctxa-surface-strong"
            role="button"
            aria-label="清除"
            @tap="clearCode"
          >
            <view class="i-ph-x h-[14px] w-[14px] text-ctxa-ink-secondary" aria-hidden="true" />
          </view>
        </view>
        <text
          class="mx-[4px] mb-[10px] mt-[8px] block min-h-[22px] text-[14px] leading-[1.55]"
          :class="message?.tone === 'error' ? 'text-ctxa-negative' : 'text-ctxa-ink-secondary'"
          :role="message ? 'alert' : undefined"
        >
          {{ message?.text ?? '' }}
        </text>
        <CtxaButton :disabled="!complete" :loading="redeeming" @click="redeem">
          兑换
        </CtxaButton>

        <view class="mt-ctxa-6">
          <text class="block px-[4px] text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            我的词本权益
          </text>
          <view class="mt-ctxa-3 overflow-hidden rounded-ctxa-md bg-ctxa-surface">
            <view v-for="row in rows" :key="row.key" class="redeem-row flex flex-col gap-[2px] px-ctxa-3 py-[14px]">
              <text class="text-[15px] text-ctxa-ink font-700">
                {{ row.title }}
              </text>
              <text class="text-[13px] text-ctxa-ink-secondary">
                {{ row.detail }}
              </text>
            </view>
            <view v-if="entitlementsFailed" class="flex items-center justify-between gap-ctxa-3 px-ctxa-3 py-[7px]" role="status">
              <text class="text-[14px] text-ctxa-ink-secondary">
                词本权益暂时未能读取
              </text>
              <view class="min-h-[44px] flex items-center text-[14px] text-ctxa-accent-strong font-700" role="button" @tap="loadEntitlements">
                重试
              </view>
            </view>
            <view v-else-if="!entitlements" class="flex flex-col gap-[9px] px-ctxa-3 py-[17px]" role="status" aria-busy="true" aria-label="词本权益加载中">
              <view class="h-[15px] w-[46%] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
              <view class="h-[12px] w-[30%] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
            </view>
            <text v-if="entitlements && !rows.length" class="block px-ctxa-3 py-[18px] text-center text-[14px] text-ctxa-ink-tertiary">
              还没有词本权益
            </text>
          </view>
        </view>

        <view class="mt-ctxa-6">
          <text class="block px-[4px] text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            兑换码说明
          </text>
          <view class="mt-ctxa-3 rounded-ctxa-md bg-ctxa-surface px-ctxa-3">
            <view class="redeem-faq py-[14px]">
              <text class="block text-[14px] text-ctxa-ink font-700 leading-[1.5]">
                兑换码从哪里来？
              </text>
              <text class="mt-[4px] block text-[14px] text-ctxa-ink-secondary leading-[1.65]">
                兑换码由 Contexta 在赠送、合作伙伴活动或官方活动中发放，不对外销售。
              </text>
            </view>
            <view class="redeem-faq py-[14px]">
              <text class="block text-[14px] text-ctxa-ink font-700 leading-[1.5]">
                能兑换什么？
              </text>
              <text class="mt-[4px] block text-[14px] text-ctxa-ink-secondary leading-[1.65]">
                一个兑换码对应一本付费词本（永久），或季度、年度会员，以兑换结果为准。会员可以学习全部付费词本。
              </text>
            </view>
            <view class="redeem-faq py-[14px]">
              <text class="block text-[14px] text-ctxa-ink font-700 leading-[1.5]">
                已有权益还能再兑换吗？
              </text>
              <text class="mt-[4px] block text-[14px] text-ctxa-ink-secondary leading-[1.65]">
                会员可以继续兑换，有效期接在当前到期日之后顺延；已经永久拥有的词本不会重复使用兑换码。
              </text>
            </view>
            <view class="redeem-faq py-[14px]">
              <text class="block text-[14px] text-ctxa-ink font-700 leading-[1.5]">
                可以转给别人吗？
              </text>
              <text class="mt-[4px] block text-[14px] text-ctxa-ink-secondary leading-[1.65]">
                每个兑换码只能使用一次，兑换后的权益只属于当前账户，不能转让；账户注销后权益作废。
              </text>
            </view>
          </view>
        </view>

        <view class="mt-ctxa-6">
          <text class="block px-[4px] text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            获得词本权益后
          </text>
          <view class="mt-ctxa-3 flex flex-col rounded-ctxa-md bg-ctxa-surface px-ctxa-3 py-[6px]">
            <view class="flex gap-[10px] py-[10px]">
              <view class="i-ph-check mt-[3px] h-[15px] w-[15px] flex-none text-ctxa-accent" aria-hidden="true" />
              <text class="text-[14px] text-ctxa-ink-secondary leading-[1.6]">
                {{ lockedCount !== null ? `解锁这本词本试学之后的全部 ${lockedCount} 个词` : '解锁付费词本试学之后的全部词' }}
              </text>
            </view>
            <view class="flex gap-[10px] py-[10px]">
              <view class="i-ph-check mt-[3px] h-[15px] w-[15px] flex-none text-ctxa-accent" aria-hidden="true" />
              <text class="text-[14px] text-ctxa-ink-secondary leading-[1.6]">
                每个词的内容和试学词一样完整，包括语境阅读、练习题和深入解析
              </text>
            </view>
            <view class="flex gap-[10px] py-[10px]">
              <view class="i-ph-check mt-[3px] h-[15px] w-[15px] flex-none text-ctxa-accent" aria-hidden="true" />
              <text class="text-[14px] text-ctxa-ink-secondary leading-[1.6]">
                {{ trialCount ? `试学的 ${trialCount} 个词的学习记录保留，接着学` : '试学的学习记录保留，接着学' }}
              </text>
            </view>
            <view class="flex gap-[10px] py-[10px]">
              <view class="i-ph-check mt-[3px] h-[15px] w-[15px] flex-none text-ctxa-accent" aria-hidden="true" />
              <text class="text-[14px] text-ctxa-ink-secondary leading-[1.6]">
                会员可以学习全部付费词本，包括有效期内新上架的
              </text>
            </view>
          </view>
        </view>
      </template>
    </view>

    <CtxaBottomSheet :open="sheetOpen" title="兑换成功" :subtitle="successText" @close="closeSheet">
      <view class="flex flex-col gap-ctxa-4 pt-ctxa-2">
        <CtxaSuccessMark :active="sheetOpen" />
        <view v-if="redeemed" class="flex flex-col gap-[8px] rounded-ctxa-md bg-ctxa-surface px-ctxa-4 py-ctxa-3">
          <view class="flex justify-between text-[14px]">
            <text class="text-ctxa-ink-tertiary">
              权益
            </text>
            <text class="text-ctxa-ink font-700">
              {{ entitlementName(redeemed) }}
            </text>
          </view>
          <view class="flex justify-between text-[14px]">
            <text class="text-ctxa-ink-tertiary">
              有效期
            </text>
            <text class="text-ctxa-ink font-700">
              {{ successTerm }}
            </text>
          </view>
        </view>
        <CtxaButton @click="goLearn">
          去学习
        </CtxaButton>
      </view>
    </CtxaBottomSheet>
  </CtxaAppShell>
</template>

<style scoped>
.redeem-row + .redeem-row,
.redeem-faq + .redeem-faq {
  border-top: 1px solid var(--ctxa-line);
}
</style>

<style>
.redeem-field__placeholder {
  color: var(--ctxa-ink-tertiary);
  font-size: 16px;
  font-weight: 400;
  letter-spacing: 0.04em;
}
</style>
