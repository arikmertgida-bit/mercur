import { ClientError } from "@mercurjs/client"

import { FetchQueryError } from "./client/client"

export const DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE =
  "discount_reference_history_incomplete"

type OpenRequestListener = (message: string) => void

/**
 * Same shape as `sellerSuspensionBridge`: every discount flow (promotions,
 * campaigns, price lists, the price grid and the CSV import) hands the
 * refusal to the single globally-mounted Prompt. The server already words the
 * message in the panel language (products, missing days, earliest start), so
 * the panel shows it as-is and never recomputes it.
 */
class DiscountReferenceBridge {
  private openRequestListeners = new Set<OpenRequestListener>()

  subscribeOpenRequest(listener: OpenRequestListener): () => void {
    this.openRequestListeners.add(listener)
    return () => {
      this.openRequestListeners.delete(listener)
    }
  }

  requestOpen(message: string): void {
    for (const listener of this.openRequestListeners) {
      listener(message)
    }
  }
}

export const discountReferenceBridge = new DiscountReferenceBridge()

/**
 * Opens the reference-price Prompt when `error` is the server's
 * `discount_reference_history_incomplete` refusal and returns `true`; any
 * other error returns `false` so the caller keeps its own toast.
 */
export const openDiscountReferencePrompt = (error: Error): boolean => {
  const isApiError =
    error instanceof ClientError || error instanceof FetchQueryError
  if (!isApiError || error.code !== DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE) {
    return false
  }

  discountReferenceBridge.requestOpen(error.message)
  return true
}
