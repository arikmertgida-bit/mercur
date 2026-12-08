import { MedusaError } from "@medusajs/framework/utils"

import { formatDiscountHistoryMessage } from "./messages"
import type { DiscountHistoryGap } from "./types"

export type { DiscountHistoryGap } from "./types"

export const DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE = "discount_reference_history_incomplete"

// Thrown by the route middlewares, before any workflow runs, so the gaps
// reach the error handlers intact and each panel words them in its own
// language. The English message is what an English panel shows.
export class DiscountReferenceHistoryError extends MedusaError {
  readonly gaps: readonly DiscountHistoryGap[]

  constructor(gaps: readonly DiscountHistoryGap[]) {
    super(
      MedusaError.Types.NOT_ALLOWED,
      formatDiscountHistoryMessage(gaps, "en"),
      DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE
    )
    this.gaps = gaps
  }
}
