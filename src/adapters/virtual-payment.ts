import type { StorePayment } from '@/domain/store'

/**
 * WeChat virtual payment (Server ADR 0104 §4). The Server signs; this only hands its parameters to
 * `wx.requestVirtualPayment` unchanged and reads how the payment sheet ended. A paid result is not
 * an entitlement: the page still waits for the Server to report the order as granted.
 */
export type VirtualPaymentResult = 'paid' | 'cancelled' | 'unavailable' | 'failed'

interface PaymentFailure {
  errCode?: number
  errMsg?: string
}

/** The price no longer matches the item registered in WeChat (Server protocol notes, contexta-server#198). */
const PRICE_MISMATCH = -15013
const USER_CANCELLED = -2

export function readVirtualPaymentFailure(failure: PaymentFailure | undefined): VirtualPaymentResult {
  if (failure?.errCode === USER_CANCELLED || /cancel/i.test(failure?.errMsg ?? ''))
    return 'cancelled'
  if (failure?.errCode === PRICE_MISMATCH)
    return 'unavailable'
  return 'failed'
}

export function requestVirtualPayment(payment: StorePayment): Promise<VirtualPaymentResult> {
  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    const pay = (wx as unknown as { requestVirtualPayment?: (options: Record<string, unknown>) => void }).requestVirtualPayment
    if (!pay) {
      resolve('failed')
      return
    }
    pay({
      mode: payment.mode,
      signData: payment.signData,
      paySig: payment.paySig,
      signature: payment.signature,
      success: () => resolve('paid'),
      fail: (failure: PaymentFailure) => resolve(readVirtualPaymentFailure(failure)),
    })
    // #endif
    // #ifndef MP-WEIXIN
    resolve('failed')
    // #endif
  })
}
