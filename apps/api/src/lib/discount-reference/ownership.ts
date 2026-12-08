import type { Query } from "@medusajs/framework"
import { z } from "zod"

import { parseRows } from "../graph-schemas"
import type { DiscountHistoryGap } from "./types"

const ProductSellerRowSchema = z.object({ product_id: z.string() })

// Core checks that a vendor names only its own products inside the route
// handler, after these middlewares. A gap on another seller's product is
// dropped here so its title and history never reach the caller; the handler
// then answers with its own ownership error.
export async function sellerOwnedGaps(
  query: Query,
  sellerId: string,
  gaps: readonly DiscountHistoryGap[]
): Promise<DiscountHistoryGap[]> {
  if (gaps.length === 0) {
    return []
  }
  const { data } = await query.graph({
    entity: "product_seller",
    fields: ["product_id"],
    filters: { seller_id: sellerId, product_id: gaps.map((gap) => gap.product_id) },
  })
  const owned = new Set(parseRows(ProductSellerRowSchema, data).map((row) => row.product_id))
  return gaps.filter((gap) => owned.has(gap.product_id))
}
