<script setup lang="ts">
import type { MembershipStatus, WordbookEntitlement } from '@/domain/entitlements'
import type { StoreOrder, StoreProduct } from '@/domain/store'
import { requestVirtualPayment } from '@/adapters/virtual-payment'
import { createUniWechatLoginCodeProvider } from '@/adapters/wechat-login'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useBadgeCelebrations } from '@/composables/useBadgeCelebrations'
import { useLearningSnapshot } from '@/composables/useLearningSnapshot'
import { useLoginEntry } from '@/composables/useLoginEntry'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { useLearningData } from '@/data/learning'
import { describeMembership, entitlementName, entitlementTerm, renewalTerm } from '@/domain/entitlements'
import { describePriceSwitch, describePurchaseOptions, describeWordbookAccess, formatPrice, monthlyPrice, StoreError } from '@/domain/store'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

// 解锁词本 / 会员 (Client ADR 0043 §3, prototype home/wordbook-purchase): every lock prompt opens this
// page for its wordbook; Profile and 我的档案 open it for memberships only. Prices come from the
// Server, and nothing opens until the Server reports the order as granted.
definePage({ layout: false, style: { navigationBarTitleText: '解锁词本' } })

const pageCanvasStyle = usePageCanvas()
const account = useAccountStore()
const learning = useLearningData()
const medals = useBadgeCelebrations()
const snapshot = useLearningSnapshot(learning)
const openLogin = useLoginEntry()
const loginRequired = computed(() => !account.isAuthenticated.value)
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))

const HELP_QA = [
  { question: '已经付款，但还没有开通？', answer: '支付结果通常几秒内确认，可以先点下方「重新查询支付结果」。超过 10 分钟仍未开通，请联系上方客服。已付款的订单不会丢失，不需要重复购买。' },
  { question: '支付失败或者中途取消了？', answer: '没有扣款时，点下方「重新支付」即可。如果微信提示已扣款但支付失败，款项通常会原路退回，到账时间以微信为准。' },
  { question: 'iPhone 提示「暂不支持非中国大陆地区苹果账号支付」？', answer: 'iPhone 上的付款经由 App Store 完成，目前只支持中国大陆地区的 Apple ID。可以在 iPhone 的「设置 → Apple ID → 媒体与购买项目」把地区切换为中国大陆后再试，或者在安卓手机上用同一个微信购买，开通后在 iPhone 上同样可以学习。仍有问题请联系上方客服。' },
  { question: '被重复扣款了怎么办？', answer: '请联系上方客服，核实后会退回多扣的款项。' },
  { question: '开通后能退款吗？', answer: '会员和内容付费为虚拟商品，开通后不支持退款。' },
  { question: '换手机或重新登录后，会员还在吗？', answer: '在。会员和已解锁的词本属于你的账户，用同一个微信登录就会保留。' },
]

const CONFIRM_ATTEMPTS = 8
const CONFIRM_INTERVAL_MS = 1500

const wordbookId = ref('')
const products = ref<StoreProduct[] | null>(null)
const loadFailed = ref(false)
const membership = ref<MembershipStatus | null>(null)
const entitlements = ref<WordbookEntitlement[]>([])
const selectedId = ref<string | null>(null)
const busy = ref<'ordering' | 'confirming' | null>(null)
/** A paid order the Server has not confirmed yet; its id lets "重新查询" ask about the same order. */
const pendingOrderId = ref<string | null>(null)
const granted = ref<StoreOrder | null>(null)
const helpOpen = ref(false)
// One key per product attempt: a retry after a lost response reuses the order instead of a second one.
let attempt: { productId: string, key: string } | null = null

const entry = computed(() => (wordbookId.value ? 'wordbook' : 'membership'))
/** Rows held per section while prices load: this wordbook then the memberships, or the memberships alone. */
const waitingPlans = computed(() => (entry.value === 'wordbook' ? [1, 2] : [2]))
const options = computed(() => describePurchaseOptions(products.value ?? [], entry.value))
const selected = computed(() => {
  const all = [options.value.book, ...options.value.memberships].filter((item): item is StoreProduct => Boolean(item))
  return all.find(item => item.productId === selectedId.value) ?? all[0] ?? null
})
const pending = computed(() => Boolean(pendingOrderId.value) || options.value.pending)
/** The top and benefits follow the selection, or the entry when nothing can be selected. */
const showsBook = computed(() => (selected.value ? selected.value.kind === 'wordbook' : entry.value === 'wordbook'))
/** Prices were read but nothing can be bought right now: say so instead of an empty action. */
const unavailableText = computed(() => {
  if (!products.value || selected.value || pending.value)
    return ''
  const access = entry.value === 'wordbook'
    ? describeWordbookAccess(products.value, entitlements.value, wordbookId.value, new Date())
    : null
  if (access === 'owned')
    return '这一本已经解锁，可以直接学习。'
  if (access === 'membership_active')
    return '会员有效期内可以学习这一本。'
  return '暂时无法购买，请稍后再试。'
})
const wordbook = computed(() => snapshot.value.wordbooks.find(item => item.id === wordbookId.value) ?? null)
const pageTitle = computed(() => (entry.value === 'wordbook' ? '解锁词本' : membership.value ? '续费会员' : '开通会员'))
const actionLabel = computed(() => {
  const product = selected.value
  if (!product)
    return '暂时无法购买'
  const name = product.kind === 'wordbook' ? '解锁这一本' : `${membership.value ? '续费' : '开通'}${product.kind === 'yearly' ? '年度会员' : '季度会员'}`
  return `${name} · ¥${formatPrice(product.priceFen)}`
})
const bookBenefits = computed(() => {
  const total = wordbook.value?.vocabularyTotal
  return [
    total ? `这一本的全部 ${total} 个词` : '这一本的全部词',
    '永久有效，一次购买，不用续费',
    '试学的学习记录保留，解锁后接着学',
    '只适用于这一本，和会员互不影响',
  ]
})
const membershipBenefits = computed(() => {
  const product = selected.value
  const days = product?.durationDays ?? (product?.kind === 'quarterly' ? 90 : 365)
  return [
    '全部付费词本的所有词',
    '有效期内新上架的付费词本也可以学',
    `${days} 天有效${membership.value ? '，接在当前到期日之后' : ''}；不自动续费，到期不扣费`,
    '试学和之前的学习记录都保留',
  ]
})
const grantedText = computed(() => {
  const entitlement = granted.value?.entitlement
  if (!entitlement)
    return ''
  return entitlement.scope.type === 'allPaid'
    ? '会员有效期内，可以学习全部付费词本的所有词。'
    : `现在可以学习「${entitlement.scope.wordbookTitle}」的全部词。`
})
const grantedTerm = computed(() => {
  const entitlement = granted.value?.entitlement
  if (!entitlement)
    return ''
  return entitlement.durationDays ? `${entitlement.durationDays} 天 · ${entitlementTerm(entitlement)}` : entitlementTerm(entitlement)
})

function planTerm(product: StoreProduct): string {
  if (product.kind === 'wordbook')
    return wordbook.value?.vocabularyTotal ? `永久 · 全部 ${wordbook.value.vocabularyTotal} 个词` : '永久'
  const days = product.durationDays ?? (product.kind === 'yearly' ? 365 : 90)
  return membership.value ? `${days} 天 · 续费后${renewalTerm(membership.value, days)}` : `${days} 天`
}

function priceSwitch(product: StoreProduct): string | null {
  return describePriceSwitch(product, new Date())
}

function planName(product: StoreProduct): string {
  if (product.kind === 'wordbook')
    return wordbook.value?.title ?? '这一本'
  return product.kind === 'yearly' ? '年度会员' : '季度会员'
}

async function load() {
  if (loginRequired.value)
    return
  loadFailed.value = false
  try {
    await bootstrapApplication()
    const [items, owned] = await Promise.all([
      learning.listStoreProducts(wordbookId.value || null),
      learning.listEntitlements().catch(() => []),
    ])
    products.value = items
    entitlements.value = owned
    membership.value = describeMembership(owned, new Date())
    if (!options.value.pending)
      pendingOrderId.value = null
    const keep = [options.value.book, ...options.value.memberships].some(item => item?.productId === selectedId.value)
    if (!keep)
      selectedId.value = options.value.defaultProductId
  }
  catch {
    loadFailed.value = products.value === null
  }
}

function select(product: StoreProduct) {
  if (!busy.value)
    selectedId.value = product.productId
}

async function pay() {
  const product = selected.value
  if (!product || busy.value || pending.value)
    return
  if (attempt?.productId !== product.productId)
    attempt = { productId: product.productId, key: createKey() }
  busy.value = 'ordering'
  try {
    await bootstrapApplication()
    const loginCode = await createUniWechatLoginCodeProvider().getCode()
    const payment = await learning.createStoreOrder({
      productId: product.productId,
      wordbookId: product.kind === 'wordbook' ? wordbookId.value : null,
      loginCode,
      idempotencyKey: attempt.key,
    })
    const result = await requestVirtualPayment(payment)
    if (result === 'cancelled') {
      showToast('已取消支付')
      return
    }
    if (result === 'unavailable') {
      showToast('这个商品暂时无法购买', 'error')
      attempt = null
      void load()
      return
    }
    if (result === 'failed') {
      showToast('支付没有完成，请稍后再试', 'error')
      return
    }
    attempt = null
    await confirm(payment.orderId)
  }
  catch (error) {
    if (error instanceof StoreError) {
      attempt = null
      if (error.reason === 'pending_order')
        showToast('上一笔支付还在确认')
      else
        showToast('这个商品暂时无法购买', 'error')
      void load()
    }
    else {
      showToast('暂时无法购买，请检查网络后重试', 'error')
    }
  }
  finally {
    if (busy.value === 'ordering')
      busy.value = null
  }
}

/** Waits for the Server to grant the order; a slow confirmation leaves it pending instead of failing. */
async function confirm(orderId: string) {
  busy.value = 'confirming'
  pendingOrderId.value = null
  const owner = medals.getAccountId()
  try {
    for (let index = 0; index < CONFIRM_ATTEMPTS; index++) {
      const order = await learning.getStoreOrder(orderId).catch(() => null)
      if (order?.status === 'granted') {
        granted.value = order
        // Every read of this order repeats its medals; the queue celebrates each one once.
        medals.celebrateGrant(owner, order.badgesGranted)
        void load()
        return
      }
      if (order?.status === 'failed' || order?.status === 'closed') {
        showToast('支付没有完成，请稍后再试', 'error')
        return
      }
      await new Promise(resolve => setTimeout(resolve, CONFIRM_INTERVAL_MS))
    }
    pendingOrderId.value = orderId
    showToast('支付结果还在确认')
  }
  finally {
    busy.value = null
  }
}

function retry() {
  helpOpen.value = false
  if (pendingOrderId.value)
    void confirm(pendingOrderId.value)
  else if (options.value.pending)
    void load()
  else
    void pay()
}

function openRedeem() {
  helpOpen.value = false
  const query = wordbookId.value ? `?wordbook=${encodeURIComponent(wordbookId.value)}` : ''
  uni.navigateTo({ url: `/pages/redeem/index${query}` })
}

// The home re-reads its words when it shows again and re-deals the current group in place.
function goLearn() {
  granted.value = null
  if (entry.value === 'wordbook')
    uni.switchTab({ url: '/pages/index' })
  else
    uni.navigateBack()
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
onShow(() => void load())
watch(pageTitle, title => uni.setNavigationBarTitle({ title }))
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :header-scrolled="headerScrolled">
    <view class="w-full flex flex-1 flex-col px-ctxa-4 pb-[180px] pt-ctxa-2">
      <template v-if="loginRequired">
        <CtxaStatusTitle :title="pageTitle" />
        <text class="mt-ctxa-2 block text-[16px] text-ctxa-ink-secondary leading-[1.6]">
          登录后可以解锁词本或开通会员。
        </text>
        <view class="mt-ctxa-5">
          <CtxaButton @click="openLogin">
            登录
          </CtxaButton>
        </view>
      </template>
      <template v-else>
        <!-- The top is the selected product: this wordbook, or the membership. -->
        <view v-if="showsBook" :key="selected?.productId ?? 'book'" class="purchase-top flex items-center gap-[14px] px-[4px] pb-[16px] pt-[4px]">
          <image v-if="wordbook" class="h-[80px] w-[64px] flex-none rounded-[10px] bg-ctxa-surface-strong" :src="wordbook.thumbnailUrl || wordbook.coverUrl" mode="aspectFill" />
          <view class="min-w-0 flex flex-col gap-[3px]">
            <text class="text-[20px] text-ctxa-ink font-700 leading-[1.35]">
              {{ wordbook?.title ?? '这一本' }}
            </text>
            <text v-if="wordbook" class="text-[13.5px] text-ctxa-ink-secondary leading-[1.5]">
              已试学 {{ wordbook.trialWordCount ?? 0 }} 个词，解锁后可以学习全部 {{ wordbook.vocabularyTotal }} 个词
            </text>
          </view>
        </view>
        <view v-else :key="selected?.productId ?? 'membership'" class="purchase-top px-[4px] pb-[18px] pt-[4px]">
          <text class="block text-[24px] text-ctxa-ink font-700 leading-[1.35]">
            Contexta 会员
          </text>
          <text class="mt-[6px] block text-[14px] text-ctxa-ink-secondary leading-[1.6]">
            一次开通，学习全部付费词本。
          </text>
        </view>
        <view class="purchase-top flex flex-col gap-[10px] rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-4 py-[14px]" role="list" aria-label="可以获得">
          <view v-for="item in (showsBook ? bookBenefits : membershipBenefits)" :key="item" class="flex gap-[10px]" role="listitem">
            <view class="i-ph-check mt-[3px] h-[16px] w-[16px] flex-none text-ctxa-accent" aria-hidden="true" />
            <text class="text-[14px] text-ctxa-ink leading-[1.55]">
              {{ item }}
            </text>
          </view>
        </view>

        <view v-if="pending" class="mt-ctxa-4 rounded-ctxa-md bg-ctxa-surface-muted px-[14px] py-[12px]" role="status">
          <text class="text-[14px] text-ctxa-ink-secondary leading-[1.55]">
            上一笔支付还在确认。如果已经付款，开通后会自动到账，不需要重复购买。可以点下方「查看解决办法」。
          </text>
        </view>

        <text v-if="loadFailed" class="mt-ctxa-6 block text-center text-[14px] text-ctxa-ink-secondary">
          暂时无法读取价格，请检查网络后重试。
        </text>
        <text v-else-if="unavailableText" class="mt-ctxa-6 block text-center text-[14px] text-ctxa-ink-secondary" role="status">
          {{ unavailableText }}
        </text>

        <!-- The plans keep their place while the prices load, so the notes below stay put. -->
        <view v-if="!products && !loadFailed" role="status" aria-busy="true" aria-label="价格加载中">
          <view v-for="(rows, section) in waitingPlans" :key="section" class="mt-ctxa-6">
            <view class="mx-[4px] h-[24px] w-[92px] rounded-ctxa-xs bg-ctxa-surface-strong" aria-hidden="true" />
            <view class="mt-[12px] flex flex-col gap-[10px]" aria-hidden="true">
              <view v-for="plan in rows" :key="plan" class="box-border min-h-[76px] flex items-center gap-[12px] border-[1.5px] border-ctxa-line rounded-ctxa-md border-solid bg-ctxa-surface px-[16px] py-[14px]">
                <view class="h-[20px] w-[20px] flex-none rounded-full bg-ctxa-surface-strong" />
                <view class="flex flex-1 flex-col gap-[9px]">
                  <view class="h-[16px] w-[84px] rounded-ctxa-xs bg-ctxa-surface-strong" />
                  <view class="h-[12px] w-[120px] rounded-ctxa-xs bg-ctxa-surface-strong" />
                </view>
                <view class="h-[22px] w-[56px] rounded-ctxa-xs bg-ctxa-surface-strong" />
              </view>
            </view>
          </view>
        </view>

        <view v-if="options.book" class="mt-ctxa-6">
          <text class="block px-[4px] pb-[10px] text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            解锁这一本
          </text>
          <view role="radiogroup" aria-label="单本">
            <view
              class="purchase-plan min-h-[76px] flex items-center gap-[12px] border-[1.5px] rounded-ctxa-md border-solid bg-ctxa-surface px-[16px] py-[14px]"
              :class="selected?.productId === options.book.productId ? 'purchase-plan--on border-ctxa-accent' : 'border-ctxa-line'"
              role="radio"
              :aria-checked="selected?.productId === options.book.productId"
              @tap="select(options.book)"
            >
              <view class="purchase-plan__radio h-[20px] w-[20px] flex-none border-[1.8px] border-ctxa-line-strong rounded-full border-solid" aria-hidden="true" />
              <view class="min-w-0 flex flex-1 flex-col">
                <text class="text-[16px] text-ctxa-ink font-700">
                  {{ planName(options.book) }}
                </text>
                <text class="mt-[3px] text-[13px] text-ctxa-ink-secondary">
                  {{ planTerm(options.book) }}
                </text>
                <text v-if="priceSwitch(options.book)" class="mt-[2px] text-[12px] text-ctxa-ink-tertiary">
                  {{ priceSwitch(options.book) }}
                </text>
              </view>
              <text class="text-[22px] text-ctxa-ink font-700 tabular-nums">
                ¥{{ formatPrice(options.book.priceFen) }}
              </text>
            </view>
          </view>
        </view>

        <view v-if="options.memberships.length" class="mt-ctxa-6">
          <text class="block px-[4px] text-[17px] text-ctxa-ink font-700 leading-[1.4]" role="heading" aria-level="2">
            {{ options.book ? '或开通会员' : '会员' }}
          </text>
          <text v-if="options.book" class="mt-[4px] block px-[4px] text-[13px] text-ctxa-ink-secondary leading-[1.55]">
            学习全部付费词本，年度和季度只是时长不同
          </text>
          <text v-if="membership" class="mt-[10px] block rounded-ctxa-md bg-ctxa-surface-muted px-[14px] py-[12px] text-[14px] text-ctxa-ink-secondary leading-[1.55]">
            你现在是{{ membership.name }}，{{ membership.term }}。续费的时长接在到期日之后。
          </text>
          <view class="mt-[12px] flex flex-col gap-[10px]" role="radiogroup" aria-label="会员时长">
            <view
              v-for="plan in options.memberships"
              :key="plan.productId"
              class="purchase-plan min-h-[76px] flex items-center gap-[12px] border-[1.5px] rounded-ctxa-md border-solid bg-ctxa-surface px-[16px] py-[14px]"
              :class="selected?.productId === plan.productId ? 'purchase-plan--on border-ctxa-accent' : 'border-ctxa-line'"
              role="radio"
              :aria-checked="selected?.productId === plan.productId"
              @tap="select(plan)"
            >
              <view class="purchase-plan__radio h-[20px] w-[20px] flex-none border-[1.8px] border-ctxa-line-strong rounded-full border-solid" aria-hidden="true" />
              <view class="min-w-0 flex flex-1 flex-col">
                <view class="flex items-center gap-[8px]">
                  <text class="text-[16px] text-ctxa-ink font-700">
                    {{ planName(plan) }}
                  </text>
                  <text v-if="plan.kind === 'yearly' && options.saving" class="text-[12px] text-ctxa-accent-strong font-700">
                    省 {{ options.saving }}%
                  </text>
                </view>
                <text class="mt-[3px] text-[13px] text-ctxa-ink-secondary">
                  {{ planTerm(plan) }}
                </text>
                <text v-if="priceSwitch(plan)" class="mt-[2px] text-[12px] text-ctxa-accent-strong">
                  {{ priceSwitch(plan) }}
                </text>
              </view>
              <view class="flex flex-col items-end">
                <text class="text-[22px] text-ctxa-ink font-700 tabular-nums">
                  ¥{{ formatPrice(plan.priceFen) }}
                </text>
                <text class="mt-[1px] text-[12px] text-ctxa-ink-tertiary">
                  折合每月 ¥{{ monthlyPrice(plan) }}
                </text>
              </view>
            </view>
          </view>
        </view>

        <view class="mt-[28px] px-[4px]">
          <text class="block text-[13px] text-ctxa-ink-secondary font-700">
            购买说明
          </text>
          <view class="mt-[8px] flex flex-col gap-[4px] text-[12.5px] text-ctxa-ink-tertiary leading-[1.7]">
            <text>1. 支付成功后立即开通，开通结果以本页和「我的」中显示为准；网络较慢时可能需要几秒钟确认。</text>
            <text>2. 会员不自动续费，到期后不会扣费。有效期内再次开通，新的时长接在当前到期日之后。</text>
            <text>3. 单本解锁永久有效，只适用于这一本词本，与会员互不影响。</text>
            <text>4. 会员和内容付费为虚拟商品，开通后不支持退款。</text>
            <text>5. 重复扣款或付款后没有开通，请点下方「查看解决办法」联系客服。</text>
            <text>6. 价格以支付页面显示为准。</text>
          </view>
          <view class="mt-[6px] flex items-center text-[13px] text-ctxa-ink-tertiary">
            <text>支付遇到问题？</text>
            <text class="purchase-link min-h-[44px] flex items-center px-[4px] text-[13px] text-ctxa-ink-secondary" role="button" @tap="helpOpen = true">
              查看解决办法
            </text>
          </view>
        </view>
      </template>
    </view>

    <view v-if="!loginRequired" class="purchase-bar fixed bottom-0 left-0 right-0 z-10 flex flex-col items-center gap-[2px] bg-ctxa-canvas px-ctxa-4 pb-[calc(14px+env(safe-area-inset-bottom))] pt-[12px]">
      <view class="w-full">
        <CtxaButton v-if="loadFailed" variant="secondary" @click="load">
          重新读取价格
        </CtxaButton>
        <CtxaButton v-else :disabled="!selected || pending || Boolean(busy) || !products" :loading="Boolean(busy)" @click="pay">
          {{ busy === 'confirming' ? '正在确认支付…' : pending ? '支付确认中' : products ? actionLabel : pageTitle }}
        </CtxaButton>
      </view>
      <view class="flex items-center text-[14px] text-ctxa-ink-tertiary">
        <text>已有兑换码？</text>
        <text class="purchase-link min-h-[44px] flex items-center px-[4px] text-[14px] text-ctxa-ink-secondary" role="button" @tap="openRedeem">
          去兑换
        </text>
      </view>
    </view>

    <CtxaBottomSheet :open="Boolean(granted)" title="开通成功" :subtitle="grantedText" @close="granted = null">
      <view class="flex flex-col gap-ctxa-4 pt-ctxa-2">
        <CtxaSuccessMark :active="Boolean(granted)" />
        <view v-if="granted?.entitlement" class="flex flex-col gap-[8px] rounded-ctxa-md bg-ctxa-surface px-ctxa-4 py-ctxa-3">
          <view class="flex justify-between text-[14px]">
            <text class="text-ctxa-ink-tertiary">
              权益
            </text>
            <text class="text-ctxa-ink font-700">
              {{ entitlementName(granted.entitlement) }}
            </text>
          </view>
          <view class="flex justify-between text-[14px]">
            <text class="text-ctxa-ink-tertiary">
              有效期
            </text>
            <text class="text-ctxa-ink font-700">
              {{ grantedTerm }}
            </text>
          </view>
        </view>
        <CtxaButton @click="goLearn">
          去学习
        </CtxaButton>
      </view>
    </CtxaBottomSheet>

    <CtxaBottomSheet :open="helpOpen" title="支付遇到问题" @close="helpOpen = false">
      <view class="flex flex-col pt-ctxa-2">
        <!-- #ifdef MP-WEIXIN -->
        <button
          class="purchase-contact min-h-[56px] w-full flex items-center gap-ctxa-3 border-0 rounded-ctxa-md bg-ctxa-surface-muted px-ctxa-4 py-ctxa-3 text-left"
          open-type="contact"
          hover-class="purchase-contact--pressed"
          aria-label="联系 Contexta 客服"
        >
          <view class="min-w-0 flex flex-1 flex-col">
            <text class="text-[15px] text-ctxa-ink font-700 leading-[1.45]">
              联系客服
            </text>
            <text class="mt-[2px] text-[13px] text-ctxa-ink-secondary leading-[1.5]">
              已付款没有开通、重复扣款，请把微信支付记录里的交易单号发给客服
            </text>
          </view>
          <view class="i-hugeicons-arrow-right-01 h-[16px] w-[16px] flex-none text-ctxa-ink-tertiary" aria-hidden="true" />
        </button>
        <!-- #endif -->
        <view class="mt-[6px]">
          <view v-for="item in HELP_QA" :key="item.question" class="purchase-faq py-[12px]">
            <text class="block text-[15px] text-ctxa-ink font-700 leading-[1.5]">
              {{ item.question }}
            </text>
            <text class="mt-[4px] block text-[14px] text-ctxa-ink-secondary leading-[1.6]">
              {{ item.answer }}
            </text>
          </view>
        </view>
        <view class="mt-ctxa-3 flex flex-col items-center gap-[2px]">
          <view class="w-full">
            <CtxaButton :disabled="Boolean(busy) || (!selected && !pending)" @click="retry">
              {{ pending ? '重新查询支付结果' : selected ? `重新支付 · ¥${formatPrice(selected.priceFen)}` : '暂时无法购买' }}
            </CtxaButton>
          </view>
          <view class="flex items-center text-[14px] text-ctxa-ink-tertiary">
            <text>已有兑换码？</text>
            <text class="purchase-link min-h-[44px] flex items-center px-[4px] text-[14px] text-ctxa-ink-secondary" role="button" @tap="openRedeem">
              去兑换
            </text>
          </view>
        </view>
      </view>
    </CtxaBottomSheet>
  </CtxaAppShell>
</template>

<style scoped>
.purchase-top {
  animation: purchase-swap 220ms ease;
}

@keyframes purchase-swap {
  from {
    opacity: 0;
    transform: translateY(4px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

/* Plans stay on a neutral surface; the choice shows in the border and the radio mark (DESIGN.md). */
.purchase-plan {
  transition: transform 160ms var(--ctxa-ease), border-color 160ms ease;
}

.purchase-plan:active {
  transform: scale(0.97);
}

.purchase-plan--on .purchase-plan__radio {
  border-color: var(--ctxa-accent);
  box-shadow: inset 0 0 0 3px var(--ctxa-surface), inset 0 0 0 10px var(--ctxa-accent);
}

/* Only the action words are links; the question beside them stays secondary text. */
.purchase-link {
  text-decoration: underline;
  text-underline-offset: 4px;
  text-decoration-color: var(--ctxa-line-strong);
}

.purchase-bar {
  box-shadow: 0 -12px 24px -18px rgba(0, 0, 0, 0.25);
}

.purchase-contact::after {
  border: 0;
}

.purchase-contact--pressed {
  opacity: 0.72;
}

.purchase-faq + .purchase-faq {
  border-top: 1px solid var(--ctxa-line);
}

@media (prefers-reduced-motion: reduce) {
  .purchase-top {
    animation: none;
  }

  .purchase-plan:active {
    transform: none;
  }
}
</style>
