import { HttpTypes } from "@medusajs/types"
import { z } from "zod"

// Medusa's return list route sends `items.reason` when the query selects
// `*items.reason`, but its HTTP return item type leaves the relation out.
const ReturnItemReasonSchema = z.object({
  reason: z.object({ label: z.string() }).nullish(),
})

export const getReturnItemReasonLabel = (
  item: HttpTypes.AdminReturnItem
): string | null => {
  const parsed = ReturnItemReasonSchema.safeParse(item)

  return parsed.success ? (parsed.data.reason?.label ?? null) : null
}
