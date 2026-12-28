<script setup lang="ts">
import type { BuddyCatalogItem, BuddyFormOption } from '@/data/buddy/repository'
import type { BuddyBundle } from '@/domain/buddy/manifest'
import { onHide, onPageScroll, onShow } from '@dcloudio/uni-app'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import CtxaAppShell from '@/components/ctxa/AppShell.vue'
import CtxaBuddyPeek from '@/components/ctxa/BuddyPeek.vue'
import CtxaBuddyThumb from '@/components/ctxa/BuddyThumb.vue'
import CtxaButton from '@/components/ctxa/Button.vue'
import CtxaConfirmDialog from '@/components/ctxa/ConfirmDialog.vue'
import CtxaStatusTitle from '@/components/ctxa/StatusTitle.vue'
import { useAppHeaderScroll } from '@/composables/useAppHeaderScroll'
import { useBadgeCelebrations } from '@/composables/useBadgeCelebrations'
import { useCountUp } from '@/composables/useCountUp'
import { usePageCanvas } from '@/composables/usePageCanvas'
import { usePageEntranceMotion } from '@/composables/usePageEntranceMotion'
import { useBuddyBundleRepository } from '@/data/buddy/bundle-repository'
import { describeBuddyOperationError, useBuddyData } from '@/data/buddy/facade'
import { useLearningData } from '@/data/learning'
import { buddyFormAction, buddyFormHint, buddyFormLabel, buddyStageTitle, catalogFormOptions } from '@/domain/buddy/forms'
import { BUDDY_GRID_GAP, buddyGridColumns, describeBuddyAction, describeBuddyCardStatus } from '@/domain/buddy/page'
import { bootstrapApplication } from '@/services/application-bootstrap'
import { showToast } from '@/services/toast'
import { useAccountStore } from '@/stores/account'

definePage({ layout: false, style: { navigationBarTitleText: '伙伴' } })

const pageCanvasStyle = usePageCanvas()

// Orchestration lives in the buddy facade (current buddy, default claim, redemption balance);
// this page only sequences it and ignores results that arrive after an account switch.
// ADR 0025: the points balance is the headline, the stage previews the selected buddy with its one
// action, and every buddy sits in a static thumbnail grid.
const account = useAccountStore()
const buddies = useBuddyData()
const learning = useLearningData()
const medals = useBadgeCelebrations()
const bundleRepository = useBuddyBundleRepository()
const { pageEntering, motionAllowed } = usePageEntranceMotion()
const { headerScrolled, updateHeaderScroll } = useAppHeaderScroll()
onPageScroll(({ scrollTop }) => updateHeaderScroll(scrollTop))
const snapshot = ref(buddies.getSnapshot())
// Bundles by buddy id; null when the buddy has no usable bundle.
const bundles = ref<Record<string, BuddyBundle | null>>({})
const bundleLoadingIds = ref<ReadonlySet<string>>(new Set())
const bundleRequests = new Map<string, number>()
const selectedId = ref<string | null>(null)
const stageFailed = ref(false)
const balance = ref<number | null>(null)
/** Until the first read settles the balance is still coming; only a failed read shows "—". */
const balanceSettled = ref(false)
const loading = ref(false)
const busyId = ref<string | null>(null)
const error = ref('')
const formsLoadingId = ref<string | null>(null)
const formsError = ref('')
const formIndex = ref(0)
const previewBundles = ref<Record<string, BuddyBundle | null>>({})
const previewLoading = ref(false)
let previewRequest = 0
const active = ref(false)
const pendingRedemption = ref<BuddyCatalogItem | null>(null)
const { displayed: displayedBalance, countTo } = useCountUp({ motionAllowed })
let accountVersion = 0
// A redemption's confirmed balance outranks any balance read that started before it.
let balanceVersion = 0
let formsRequest = 0
// An account switch during a request asks for a fresh load once that request settles.
let reloadPending = false
let stop: (() => void) | undefined

const STAGE_SIZE = 208
// H5 keeps a 440px mobile stage; the page has 16px side padding.
const gridColumns = buddyGridColumns(Math.min(uni.getWindowInfo().windowWidth, 440) - 32)

const catalog = computed(() => snapshot.value.catalog)
const currentId = computed(() => snapshot.value.state?.currentBuddyId ?? null)
const ownedIds = computed(() => new Set(snapshot.value.state?.owned.map(item => item.buddyId) ?? []))
const ownedCount = computed(() => catalog.value.filter(item => ownedIds.value.has(item.id)).length)
const selected = computed(() => (
  catalog.value.find(item => item.id === selectedId.value)
  ?? catalog.value.find(item => item.id === currentId.value)
  ?? catalog.value[0]
  ?? null
))
const bundlesLoading = computed(() => !!selected.value && bundleLoadingIds.value.has(selected.value.id))
const ownership = computed(() => ({ currentBuddyId: currentId.value, ownedIds: ownedIds.value, balance: balance.value }))
const cards = computed(() => catalog.value.map(item => ({
  item,
  status: describeBuddyCardStatus(item, ownership.value),
})))
const selectedForms = computed(() => selected.value ? snapshot.value.formsByBuddy[selected.value.id] ?? null : null)
const selectedOwned = computed(() => !!selected.value && ownedIds.value.has(selected.value.id))
// Owned buddies use their confirmed forms; others preview the catalog forms until they are owned.
const formOptions = computed(() => {
  if (!selected.value)
    return []
  if (selectedOwned.value)
    return selectedForms.value?.forms ?? []
  return selected.value.available ? catalogFormOptions(selected.value) : []
})
const hasFormChoices = computed(() => formOptions.value.length > 1)
const formControlsExpected = computed(() => hasFormChoices.value || (selectedOwned.value && (selected.value?.forms.length ?? 0) > 1))
// Keep the same keyed swiper/player when form metadata arrives after its current art.
const stageForms = computed(() => {
  if (formOptions.value.length)
    return formOptions.value
  const form = selected.value ? buddies.selectedForm(selected.value.id) : null
  return form ? [{ formId: form.formId, name: form.name ?? buddyFormLabel(form.formId) }] : []
})
const previewForm = computed(() => hasFormChoices.value ? formOptions.value[formIndex.value] ?? null : null)
const previewKey = computed(() => previewForm.value && selected.value ? `${selected.value.id}:${previewForm.value.formId}:${previewForm.value.bundleVersion}` : '')
const stageBundle = computed(() => {
  const current = selected.value ? bundles.value[selected.value.id] ?? null : null
  if (!previewForm.value)
    return current
  return previewBundles.value[previewKey.value]
    ?? (current?.form === previewForm.value.formId && current.version === previewForm.value.bundleVersion ? current : null)
})
const stageLoading = computed(() => previewForm.value ? previewLoading.value : bundlesLoading.value)
// Neighbouring forms are rendered settled beside the current one, so a swipe carries the whole
// stage with its buddy instead of sliding in an empty panel that the art then climbs into.
function formBundle(form: BuddyFormOption): BuddyBundle | null {
  if (!selected.value)
    return null
  const current = bundles.value[selected.value.id] ?? null
  return previewBundles.value[`${selected.value.id}:${form.formId}:${form.bundleVersion}`]
    ?? (current?.form === form.formId && current.version === form.bundleVersion ? current : null)
}
function slideBundle(index: number): BuddyBundle | null {
  if (index === formIndex.value)
    return stageBundle.value
  const form = hasFormChoices.value ? formOptions.value[index] : null
  return form ? formBundle(form) : null
}
const stageAction = computed(() => {
  if (!selected.value)
    return null
  if (previewForm.value && selectedOwned.value && selectedForms.value)
    return buddyFormAction(previewForm.value, selectedForms.value.selectedFormId, currentId.value === selected.value.id)
  // An unowned buddy is claimed or redeemed from its base form; advanced previews show their level.
  if (previewForm.value && previewForm.value.formId !== 'base')
    return buddyFormAction(previewForm.value, 'base', false)
  return describeBuddyAction(selected.value, ownership.value)
})
const formHint = computed(() => previewForm.value
  ? buddyFormHint(previewForm.value, selectedOwned.value, selectedForms.value?.accountLevel ?? null)
  : '')

watch(() => [selected.value?.id, selectedForms.value?.buddyId] as const, () => {
  const index = formOptions.value.findIndex(form => form.formId === selectedForms.value?.selectedFormId)
  formIndex.value = Math.max(index, 0)
}, { immediate: true })

watch(previewKey, async (key) => {
  const request = ++previewRequest
  stageFailed.value = false
  const form = previewForm.value
  const buddyId = selected.value?.id
  if (!key || !form?.assetBundleUrl || !form.bundleVersion || !buddyId) {
    previewLoading.value = false
    return
  }
  if (previewBundles.value[key]) {
    previewLoading.value = false
    return
  }
  const current = bundles.value[buddyId]
  if (current?.form === form.formId && current.version === form.bundleVersion) {
    previewBundles.value = { ...previewBundles.value, [key]: current }
    previewLoading.value = false
    return
  }
  previewLoading.value = true
  const bundle = await bundleRepository.loadBundle(form.assetBundleUrl, form.bundleVersion).catch(() => null)
  if (request !== previewRequest)
    return
  previewBundles.value = { ...previewBundles.value, [key]: bundle?.buddyId === buddyId && bundle.form === form.formId ? bundle : null }
  previewLoading.value = false
}, { immediate: true })

// Preload every previewable form so neighbours are ready before they are swiped in.
watch(() => hasFormChoices.value ? formOptions.value.map(form => `${selected.value?.id}:${form.formId}:${form.bundleVersion}`).join('|') : '', () => {
  const buddyId = selected.value?.id
  const version = accountVersion
  if (!buddyId || !hasFormChoices.value)
    return
  for (const form of formOptions.value) {
    const key = `${buddyId}:${form.formId}:${form.bundleVersion}`
    if (!form.assetBundleUrl || !form.bundleVersion || key in previewBundles.value || formBundle(form))
      continue
    void bundleRepository.loadBundle(form.assetBundleUrl, form.bundleVersion).catch(() => null).then((bundle) => {
      if (version !== accountVersion || key in previewBundles.value)
        return
      previewBundles.value = { ...previewBundles.value, [key]: bundle?.buddyId === buddyId && bundle.form === form.formId ? bundle : null }
    })
  }
}, { immediate: true })

watch(() => selected.value?.id, () => {
  formsError.value = ''
  if (!loading.value && !busyId.value)
    void loadSelectedForms(accountVersion)
})

watch(() => account.currentAccount.value?.id, () => {
  accountVersion++
  bundleRequests.clear()
  bundleLoadingIds.value = new Set()
  formsRequest++
  formsLoadingId.value = null
  loading.value = false
  busyId.value = null
  bundles.value = {}
  previewBundles.value = {}
  previewRequest++
  previewLoading.value = false
  selectedId.value = null
  pendingRedemption.value = null
  stageFailed.value = false
  balance.value = null
  balanceSettled.value = false
  error.value = ''
  formsError.value = ''
  if (active.value)
    void load()
})

// Page entry counts up from zero; a redemption counts from the old balance to the confirmed one.
watch(balance, (next, previous) => countTo(next, previous ?? 0))

watch(() => `${selected.value?.id ?? ''}|${bundleKey(stageBundle.value)}`, () => {
  stageFailed.value = false
})

function runPendingReload() {
  if (reloadPending && active.value && !loading.value && !busyId.value) {
    reloadPending = false
    void load()
  }
}

onMounted(() => {
  stop = buddies.subscribe(value => snapshot.value = value)
})
onUnmounted(() => stop?.())
onShow(() => {
  active.value = true
  void load()
})
onHide(() => {
  active.value = false
})

function stageTitle(buddyId: string, buddyName: string): string {
  const form = previewForm.value ?? buddies.selectedForm(buddyId)
  return buddyStageTitle(buddyName, form?.formId, form?.name ?? buddyFormLabel(form?.formId))
}

async function loadSelectedForms(version: number) {
  const id = selected.value?.id
  if (!id || !ownedIds.value.has(id))
    return
  const request = ++formsRequest
  formsLoadingId.value = id
  formsError.value = ''
  try {
    await buddies.loadForms(id)
    if (version === accountVersion)
      await loadBundles(version, [id])
  }
  catch {
    if (request === formsRequest && version === accountVersion && selected.value?.id === id)
      formsError.value = '形态暂时无法加载，请重试。'
  }
  finally {
    if (request === formsRequest)
      formsLoadingId.value = null
  }
}

async function setFormAndBuddy(item: BuddyCatalogItem, form: BuddyFormOption) {
  const details = selectedForms.value
  if (!details || busyId.value || loading.value || formsLoadingId.value)
    return
  const version = accountVersion
  busyId.value = item.id
  formsError.value = ''
  let formSaved = false
  try {
    if (form.formId !== details.selectedFormId) {
      await buddies.selectForm(item.id, form.formId)
      formSaved = true
      if (version !== accountVersion)
        return
      await loadBundles(version, [item.id])
    }
    if (version !== accountVersion)
      return
    if (currentId.value !== item.id)
      await buddies.select(item.id)
    if (version === accountVersion)
      showToast(`已切换为 ${item.name}`, 'success')
  }
  catch (cause) {
    if (version === accountVersion && selected.value?.id === item.id) {
      formsError.value = formSaved && currentId.value !== item.id
        ? '形态已保存，但伙伴切换失败，请重试。'
        : describeBuddyOperationError(cause)
    }
  }
  finally {
    if (version === accountVersion) {
      busyId.value = null
      runPendingReload()
    }
    if (version === accountVersion && selected.value?.id !== item.id)
      void loadSelectedForms(version)
  }
}

function showForm(index: number) {
  if (!busyId.value)
    formIndex.value = index
}

// Deck geometry: a neighbour sits DECK_OFFSET px to the side at DECK_SCALE; dragging DECK_SWIPE px moves one card.
const DECK_OFFSET = 56
const DECK_SCALE = 0.84
const DECK_SWIPE = 160
const DECK_COMMIT = 48
const dragX = ref(0)
const dragging = ref(false)
let touchStart: { x: number, y: number } | null = null
let dragAxis: 'x' | 'y' | null = null

interface DeckTouchEvent { touches: { clientX?: number, clientY?: number, pageX?: number, pageY?: number }[] }

function touchPoint(event: DeckTouchEvent) {
  const touch = event.touches[0]
  return touch ? { x: touch.clientX ?? touch.pageX ?? 0, y: touch.clientY ?? touch.pageY ?? 0 } : null
}

function deckStart(event: DeckTouchEvent) {
  touchStart = hasFormChoices.value && !busyId.value ? touchPoint(event) : null
  dragAxis = null
}

function deckMove(event: DeckTouchEvent) {
  const point = touchPoint(event)
  if (!touchStart || !point)
    return
  const dx = point.x - touchStart.x
  const dy = point.y - touchStart.y
  if (!dragAxis && Math.abs(dx) + Math.abs(dy) > 8)
    dragAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
  if (dragAxis !== 'x')
    return
  dragging.value = true
  // Past the first or last form the deck resists instead of revealing an empty slot.
  const atEdge = (formIndex.value === 0 && dx > 0) || (formIndex.value === formOptions.value.length - 1 && dx < 0)
  dragX.value = atEdge ? dx / 3 : Math.max(-DECK_SWIPE, Math.min(DECK_SWIPE, dx))
}

function deckEnd() {
  if (dragging.value && !busyId.value) {
    if (dragX.value <= -DECK_COMMIT && formIndex.value < formOptions.value.length - 1)
      showForm(formIndex.value + 1)
    else if (dragX.value >= DECK_COMMIT && formIndex.value > 0)
      showForm(formIndex.value - 1)
  }
  dragX.value = 0
  dragging.value = false
  touchStart = null
  dragAxis = null
}

/** Signed distance from the front slot in cards, following the finger while dragging. */
function deckPosition(index: number) {
  return index - formIndex.value + dragX.value / DECK_SWIPE
}

function deckCardStyle(index: number) {
  const position = deckPosition(index)
  const distance = Math.abs(position)
  const near = Math.min(distance, 1)
  const x = Math.sign(position) * Math.min(distance, 1.5) * DECK_OFFSET
  const scale = 1 - near * (1 - DECK_SCALE)
  const ease = 'cubic-bezier(0.22, 1, 0.36, 1)'
  return {
    marginLeft: `${-STAGE_SIZE / 2}px`,
    transform: `translate3d(${x}px, 0, 0) scale(${scale})`,
    opacity: distance > 1 ? Math.max(0, 1 - (distance - 1) * 2) : 1,
    zIndex: 10 - Math.round(distance * 4),
    transition: dragging.value || !motionAllowed ? 'none' : `transform 320ms ${ease}, opacity 320ms ${ease}`,
  }
}

function deckShadeStyle(index: number) {
  return {
    opacity: Math.min(Math.abs(deckPosition(index)), 1) * 0.5,
    transition: dragging.value || !motionAllowed ? 'none' : 'opacity 320ms cubic-bezier(0.22, 1, 0.36, 1)',
  }
}

function bundleKey(bundle: BuddyBundle | null | undefined) {
  return bundle ? `${bundle.buddyId}:${bundle.form}:${bundle.version}` : ''
}

/** The balance is a side read: when it fails the page shows "—" and the buddies stay usable. */
async function refreshBalance(version: number) {
  const requested = balanceVersion
  try {
    await learning.loadGrowth()
    if (version === accountVersion && requested === balanceVersion)
      balance.value = learning.getSnapshot().growth?.pointsBalance ?? null
  }
  catch {}
  finally {
    if (version === accountVersion)
      balanceSettled.value = true
  }
}

/**
 * Loads each buddy's bundle for the grid and the stage. An unchanged bundle keeps its object, so
 * the stage entrance plays only for a buddy or form that is new.
 */
async function loadBundles(version: number, ids = catalog.value.map(item => item.id)) {
  if (version !== accountVersion)
    return
  await Promise.all(ids.map(async (id) => {
    const request = (bundleRequests.get(id) ?? 0) + 1
    bundleRequests.set(id, request)
    bundleLoadingIds.value = new Set([...bundleLoadingIds.value, id])
    try {
      const bundle = await buddies.loadBundle(id)
      if (version !== accountVersion || request !== bundleRequests.get(id))
        return
      const form = buddies.selectedForm(id)
      const previous = bundles.value[id]
      // Download failures resolve null. Keep the old art only for that same confirmed form.
      if (!bundle && previous && form && previous.form === form.formId && previous.version === form.bundleVersion)
        return
      if (bundleKey(bundle) !== bundleKey(previous) || !(id in bundles.value))
        bundles.value = { ...bundles.value, [id]: bundle }
    }
    catch { /* An unchanged successful resource remains visible on refresh failure. */ }
    finally {
      if (version === accountVersion && request === bundleRequests.get(id))
        bundleLoadingIds.value = new Set([...bundleLoadingIds.value].filter(entry => entry !== id))
    }
  }))
}

async function load() {
  if (loading.value || busyId.value) {
    reloadPending = true
    return
  }
  reloadPending = false
  const version = accountVersion
  loading.value = true
  error.value = ''
  try {
    await bootstrapApplication()
    if (version !== accountVersion || !account.currentAccount.value)
      return
    void refreshBalance(version)
    await buddies.ensureCurrentBuddy()
    if (version !== accountVersion)
      return
    void loadBundles(version)
    void loadSelectedForms(version)
  }
  catch {
    if (version === accountVersion)
      error.value = '伙伴暂时无法加载，请稍后重试。'
  }
  finally {
    if (version === accountVersion) {
      loading.value = false
      runPendingReload()
    }
  }
}

function selectBuddy(item: BuddyCatalogItem) {
  selectedId.value = item.id
}

/** A redemption spends points, so it asks first; claiming and switching act at once. */
function runStageAction() {
  const item = selected.value
  const action = stageAction.value
  if (!item || !action || action.disabled || busyId.value || loading.value)
    return
  if (action.kind === 'set-form-buddy' && previewForm.value) {
    void setFormAndBuddy(item, previewForm.value)
    return
  }
  if (action.kind === 'redeem') {
    pendingRedemption.value = item
    return
  }
  void act(item, action.kind)
}

/** Re-checks the offer at confirm time: ownership, the balance or a running request may have changed. */
function confirmRedemption() {
  const item = pendingRedemption.value
  if (!item || busyId.value || loading.value)
    return
  pendingRedemption.value = null
  if (describeBuddyAction(item, ownership.value).kind === 'redeem')
    void act(item, 'redeem')
}

const redemptionDescription = computed(() => {
  const item = pendingRedemption.value
  if (!item)
    return ''
  return balance.value === null
    ? `将使用 ${item.pricePoints} 积分。`
    : `将使用 ${item.pricePoints} 积分，兑换后余额 ${balance.value - item.pricePoints} 积分。`
})

async function act(item: BuddyCatalogItem, kind: string) {
  if (busyId.value || loading.value)
    return
  const version = accountVersion
  busyId.value = item.id
  error.value = ''
  try {
    if (kind === 'select') {
      await buddies.select(item.id)
      showToast(`已切换为 ${item.name}`, 'success')
    }
    else if (kind === 'claim') {
      await buddies.claimFree(item.id)
      showToast(`已领取 ${item.name}`, 'success')
    }
    else {
      // Only a redemption spends points; the Server returns the confirmed balance with it.
      balanceVersion++
      const owner = medals.getAccountId()
      const { pointsBalance, badgesGranted } = await buddies.redeem(item.id)
      // Already owned (ADR 0040): the facade reloaded the buddies; nothing was charged, so the
      // balance is read again and no toast is shown.
      if (pointsBalance === null) {
        void refreshBalance(version)
      }
      else {
        if (version === accountVersion)
          balance.value = pointsBalance
        showToast(`已兑换 ${item.name}`, 'success')
        void learning.loadGrowth().catch(() => {})
        // The first paid buddy grants a medal; its dialog waits for the confirm dialog to finish closing.
        medals.celebrateGrant(owner, badgesGranted)
      }
    }
    // Owning a buddy can change which form it shows.
    await loadBundles(version, [item.id])
    if (version === accountVersion)
      await loadSelectedForms(version)
  }
  catch (cause) {
    if (version === accountVersion)
      error.value = describeBuddyOperationError(cause)
  }
  finally {
    if (version === accountVersion) {
      busyId.value = null
      runPendingReload()
    }
  }
}

function retryStage() {
  stageFailed.value = false
  if (previewForm.value) {
    const key = previewKey.value
    const form = previewForm.value
    const id = selected.value?.id
    if (form.assetBundleUrl && form.bundleVersion && id) {
      previewLoading.value = true
      const request = ++previewRequest
      void bundleRepository.loadBundle(form.assetBundleUrl, form.bundleVersion).catch(() => null).then((bundle) => {
        if (request !== previewRequest)
          return
        previewBundles.value = { ...previewBundles.value, [key]: bundle?.buddyId === id && bundle.form === form.formId ? bundle : null }
        previewLoading.value = false
      })
    }
    return
  }
  if (selected.value) {
    const next = { ...bundles.value }
    delete next[selected.value.id]
    bundles.value = next
    void loadBundles(accountVersion, [selected.value.id])
  }
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="pageCanvasStyle" />
  <!-- #endif -->
  <CtxaAppShell back header :header-scrolled="headerScrolled">
    <view class="w-full flex flex-1 flex-col gap-ctxa-5 px-ctxa-4 pb-ctxa-8" data-page-motion :data-animation-controller="pageEntering ? 'true' : 'false'">
      <view class="flex flex-col" data-animate style="--stagger: 0">
        <CtxaStatusTitle title="我的伙伴">
          <template #aside>
            <view
              v-if="catalog.length > 0"
              class="flex flex-none items-baseline gap-ctxa-1 text-[13px] text-ctxa-ink-tertiary tabular-nums"
              role="text"
              :aria-label="`已拥有 ${ownedCount} 位，共 ${catalog.length} 位`"
            >
              <text aria-hidden="true">
                已拥有
              </text>
              <text class="text-[23px] text-ctxa-ink font-700 leading-none" aria-hidden="true">
                {{ ownedCount }}
              </text>
              <text aria-hidden="true">
                / {{ catalog.length }}
              </text>
            </view>
          </template>
        </CtxaStatusTitle>

        <!-- The balance is the page's headline: no container, a label, a large number and how points are earned. -->
        <view
          class="flex flex-col items-start gap-ctxa-1 px-ctxa-1 pb-ctxa-2 pt-ctxa-3"
          role="text"
          :aria-label="balance === null ? (balanceSettled || error ? '积分余额暂不可用' : '积分余额加载中') : `积分余额 ${balance}`"
        >
          <text class="text-[14px] text-ctxa-ink-secondary leading-[1.45]" aria-hidden="true">
            积分余额
          </text>
          <view class="flex items-baseline gap-[6px]" aria-hidden="true">
            <view v-if="balance === null && !balanceSettled && !error" class="h-[59px] flex items-center">
              <view class="h-[42px] w-[132px] rounded-ctxa-sm bg-ctxa-surface-strong" />
            </view>
            <text v-else class="text-[56px] text-ctxa-ink font-700 leading-[1.05] tracking-[-0.02em] tabular-nums">
              {{ displayedBalance ?? '—' }}
            </text>
          </view>
          <text class="text-[13px] text-ctxa-ink-tertiary leading-[1.45]" aria-hidden="true">
            首次完整学完一个词可得积分，用于兑换伙伴
          </text>
        </view>
      </view>

      <view class="flex flex-col items-center gap-[10px] rounded-ctxa-lg bg-ctxa-surface px-ctxa-4 pb-ctxa-4 pt-ctxa-5" data-animate style="--stagger: 1">
        <!-- Forms are a stacked deck: the current card in front, its neighbours smaller behind it on either side. -->
        <view
          v-if="stageForms.length"
          class="relative w-full"
          :style="{ height: `${STAGE_SIZE}px` }"
          role="group"
          :aria-label="hasFormChoices ? '左右滑动切换伙伴形态' : undefined"
          @touchstart="deckStart"
          @touchmove="deckMove"
          @touchend="deckEnd"
          @touchcancel="deckEnd"
        >
          <view
            v-for="(form, index) in stageForms"
            :key="`${selected?.id}:${form.formId}`"
            class="absolute left-[50%] top-0"
            :style="deckCardStyle(index)"
          >
            <CtxaBuddyPeek
              v-if="slideBundle(index) && !(index === formIndex && stageFailed)"
              :bundle="slideBundle(index)"
              :size="STAGE_SIZE"
              framed wait-for-layers
              :active="active && index === formIndex"
              :interactive="index === formIndex"
              :label="buddyStageTitle(selected?.name ?? '伙伴', form.formId, form.name)"
              @failed="index === formIndex && (stageFailed = true)"
            />
            <view v-else class="flex items-center justify-center rounded-ctxa-md bg-ctxa-buddy-stage" :style="{ width: `${STAGE_SIZE}px`, height: `${STAGE_SIZE}px` }">
              <text v-if="index === formIndex && !stageLoading" class="px-ctxa-4 text-center text-[14px] text-ctxa-ink-secondary leading-[1.6]">
                伙伴形象暂时无法显示
              </text>
            </view>
            <!-- A card behind the front one fades toward the surface and brings itself forward on tap. -->
            <view
              v-if="index !== formIndex"
              class="absolute inset-0 rounded-ctxa-md bg-ctxa-surface"
              :style="deckShadeStyle(index)"
              role="button"
              :aria-label="buddyStageTitle(selected?.name ?? '伙伴', form.formId, form.name)"
              @tap="showForm(index)"
            />
          </view>
        </view>
        <view v-else class="flex items-center justify-center rounded-ctxa-md bg-ctxa-surface-muted" :style="{ width: `${STAGE_SIZE}px`, height: `${STAGE_SIZE}px` }">
          <text v-if="(snapshot.ready || error) && !bundlesLoading" class="px-ctxa-4 text-center text-[14px] text-ctxa-ink-secondary leading-[1.6]">
            {{ selected ? '伙伴形象暂时无法显示' : error ? '伙伴暂时无法读取' : '暂无可用伙伴' }}
          </text>
        </view>
        <template v-if="selected">
          <text class="max-w-full whitespace-nowrap text-[18px] text-ctxa-ink font-700 leading-[1.4]">
            {{ stageTitle(selected.id, selected.name) }}
          </text>
          <template v-if="formControlsExpected">
            <view class="h-[44px] flex items-center justify-center" role="group" aria-label="选择伙伴形态">
              <view v-for="(form, index) in formOptions" :key="form.formId" class="buddy-dot h-[44px] w-[44px] flex items-center justify-center" role="button" :tabindex="busyId ? -1 : 0" :aria-label="buddyStageTitle(selected?.name ?? '伙伴', form.formId, form.name)" :aria-current="index === formIndex ? 'true' : 'false'" @tap="showForm(index)">
                <view class="h-[6px] rounded-full" :class="index === formIndex ? 'w-[18px] bg-ctxa-accent-strong' : 'w-[6px] bg-ctxa-line-strong'" />
              </view>
              <view v-if="!formOptions.length" class="h-[6px] w-[62px] rounded-ctxa-round bg-ctxa-surface-strong" aria-hidden="true" />
            </view>
            <text class="min-h-[19px] text-[13px] text-ctxa-ink-secondary">
              {{ formHint }}
            </text>
          </template>
          <CtxaButton
            v-if="(!stageBundle || stageFailed) && !stageLoading"
            variant="quiet"
            :block="false"
            @click="retryStage"
          >
            重新加载
          </CtxaButton>
          <view v-if="stageAction" class="mt-ctxa-1 w-full">
            <CtxaButton
              :disabled="stageAction.disabled || loading || busyId !== null || formsLoadingId === selected.id || (selectedOwned && !!formsError)"
              :loading="busyId === selected.id"
              :aria-label="`${stageAction.label}：${selected.name}`"
              @click="runStageAction"
            >
              {{ stageAction.label }}
            </CtxaButton>
          </view>
        </template>
        <template v-else-if="!snapshot.ready && !error">
          <view class="h-[25px] w-[120px] rounded-ctxa-xs bg-ctxa-surface-strong" />
          <view class="h-[19px] w-[64px] rounded-ctxa-xs bg-ctxa-surface-strong" />
          <view class="h-[52px] w-full rounded-ctxa-md bg-ctxa-surface-muted" />
        </template>
      </view>

      <view v-if="selectedOwned && formsError" class="flex flex-col items-start gap-ctxa-1" role="alert">
        <text class="text-[14px] text-ctxa-ink-secondary">
          {{ formsError }}
        </text>
        <CtxaButton variant="quiet" :block="false" :disabled="busyId !== null || formsLoadingId !== null" @click="loadSelectedForms(accountVersion)">
          重新加载形态
        </CtxaButton>
      </view>

      <view v-if="error" class="rounded-ctxa-md bg-ctxa-surface p-ctxa-4" role="alert">
        <text class="text-[14px] text-ctxa-ink-secondary">
          {{ error }}
        </text>
        <CtxaButton variant="quiet" :block="false" @click="load">
          重新加载
        </CtxaButton>
      </view>

      <view class="flex flex-col gap-ctxa-3" data-animate style="--stagger: 2">
        <text class="text-[18px] text-ctxa-ink font-700" role="heading" aria-level="2">
          全部伙伴
        </text>
        <view v-if="!snapshot.ready && !error" class="grid gap-ctxa-3" :style="{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))` }" aria-label="伙伴目录加载中">
          <view v-for="index in gridColumns" :key="index" class="flex flex-col gap-ctxa-2 rounded-ctxa-md bg-ctxa-surface p-ctxa-2">
            <view class="w-full rounded-ctxa-sm bg-ctxa-surface-muted pb-[100%]" /><view class="h-[18px] w-[70%] rounded-ctxa-xs bg-ctxa-surface-strong" /><view class="h-[14px] w-[50%] rounded-ctxa-xs bg-ctxa-surface-strong" />
          </view>
        </view>
        <text v-else-if="snapshot.ready && catalog.length === 0" class="text-[14px] text-ctxa-ink-secondary">
          暂无可用伙伴
        </text>
        <view
          v-else-if="catalog.length"
          class="ctxa-content-reveal grid"
          role="listbox"
          aria-label="全部伙伴"
          :style="{ gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`, gap: `${BUDDY_GRID_GAP}px` }"
        >
          <view
            v-for="{ item, status } in cards"
            :key="item.id"
            class="buddy-card box-border min-w-0 flex flex-col gap-[6px] border-2 rounded-ctxa-md border-solid bg-ctxa-surface px-[6px] pb-[10px] pt-[6px]"
            :class="selected?.id === item.id ? 'border-ctxa-accent' : 'border-transparent'"
            role="option"
            tabindex="0"
            :aria-selected="selected?.id === item.id ? 'true' : 'false'"
            :aria-label="`${item.name}，${status.text}`"
            @tap="selectBuddy(item)"
          >
            <CtxaBuddyThumb :bundle="bundles[item.id] ?? null" :loading="bundleLoadingIds.has(item.id)" @retry="loadBundles(accountVersion, [item.id])" />
            <text class="overflow-hidden text-ellipsis whitespace-nowrap px-ctxa-1 text-[14px] text-ctxa-ink font-700 leading-[1.3]" aria-hidden="true">
              {{ item.name }}
            </text>
            <view
              class="min-h-[18px] flex items-center gap-[3px] px-ctxa-1 text-[12px] leading-[1.4] tabular-nums"
              :class="{
                'text-ctxa-accent-strong font-700': status.tone === 'current',
                'text-ctxa-ink-secondary': status.tone === 'owned',
                'text-ctxa-ink-tertiary': status.tone === 'plain',
              }"
              aria-hidden="true"
            >
              <view v-if="status.tone === 'current'" class="i-hugeicons-tick-02 h-[12px] w-[12px] flex-none" />
              <text>{{ status.text }}</text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <CtxaConfirmDialog
      :open="pendingRedemption !== null"
      :title="pendingRedemption ? `兑换 ${pendingRedemption.name}？` : ''"
      :description="redemptionDescription"
      confirm-text="兑换"
      @close="pendingRedemption = null"
      @confirm="confirmRedemption"
    />
  </CtxaAppShell>
</template>

<style scoped>
.buddy-card {
  cursor: pointer;
  transition: border-color 160ms var(--ctxa-ease), transform 160ms var(--ctxa-ease);
}

.buddy-card:active {
  transform: scale(0.97);
}

/* #ifdef H5 */
.buddy-card:focus-visible,
.buddy-dot:focus-visible {
  outline: 3px solid var(--ctxa-focus);
  outline-offset: -4px;
}
/* #endif */

.buddy-dot {
  cursor: pointer;
}

@media (prefers-reduced-motion: reduce) {
  .buddy-card {
    transition: none;
  }

  .buddy-card:active {
    transform: none;
  }
}
</style>
