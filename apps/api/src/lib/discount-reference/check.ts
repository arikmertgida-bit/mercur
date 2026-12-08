import type { Query } from "@medusajs/framework"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "zod"

import { REFERENCE_PRICE_WINDOW_DAYS, VARIANT_PRICE_HISTORY_MODULE } from "../../modules/variant-price-history"
import VariantPriceHistoryService from "../../modules/variant-price-history/service"
import { parseRows } from "../graph-schemas"
import { assessDiscountHistory, istanbulDaysBefore, loadTrackedSnapshotDates } from "../reference-price"
import { listOneRegionPerCurrency } from "../resolve-region"
import { DiscountReferenceHistoryError } from "./errors"
import type { DiscountHistoryGap } from "./types"

export type VariantDiscountRequest = {
  variant_id: string
  // null: every currency the storefront sells in (a percentage promotion).
  currency_code: string | null
  starts_at: Date
}

const ProductVariantsRowSchema = z.object({
  id: z.string(),
  variants: z.array(z.object({ id: z.string() })).nullable().optional(),
})

const VariantProductRowSchema = z.object({
  id: z.string(),
  product: z.object({ id: z.string(), title: z.string() }).nullable().optional(),
})

export async function listProductVariantIds(
  query: Query,
  productIds: readonly string[]
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (productIds.length === 0) {
    return result
  }
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "variants.id"],
    filters: { id: [...productIds] },
  })
  for (const product of parseRows(ProductVariantsRowSchema, data)) {
    result.set(
      product.id,
      (product.variants ?? []).map((variant) => variant.id)
    )
  }
  return result
}

type VariantGap = { missing_days: number; earliest_start_date: string }

function mergeGap(current: VariantGap | undefined, next: VariantGap): VariantGap {
  if (!current) {
    return next
  }
  return {
    missing_days: Math.max(current.missing_days, next.missing_days),
    earliest_start_date:
      next.earliest_start_date > current.earliest_start_date
        ? next.earliest_start_date
        : current.earliest_start_date,
  }
}

async function toProductGaps(
  query: Query,
  gapByVariantId: ReadonlyMap<string, VariantGap>
): Promise<DiscountHistoryGap[]> {
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "product.id", "product.title"],
    filters: { id: [...gapByVariantId.keys()] },
  })

  const byProductId = new Map<string, DiscountHistoryGap>()
  for (const variant of parseRows(VariantProductRowSchema, data)) {
    const gap = gapByVariantId.get(variant.id)
    if (!gap || !variant.product) {
      continue
    }
    const merged = mergeGap(byProductId.get(variant.product.id), gap)
    byProductId.set(variant.product.id, {
      product_id: variant.product.id,
      product_title: variant.product.title,
      ...merged,
    })
  }

  return [...byProductId.values()].sort((a, b) => a.product_title.localeCompare(b.product_title))
}

// A product may carry a discount only when every one of its variants has a
// tracked price on each of the ten days before the discount starts — the same
// days the storefront counts before it shows a "was" price.
export async function findDiscountHistoryGaps(
  container: MedusaContainer,
  requests: readonly VariantDiscountRequest[],
  now: Date = new Date()
): Promise<DiscountHistoryGap[]> {
  if (requests.length === 0) {
    return []
  }

  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const service = container.resolve<VariantPriceHistoryService>(VARIANT_PRICE_HISTORY_MODULE)

  const storeCurrencies = requests.some((request) => request.currency_code === null)
    ? (await listOneRegionPerCurrency(query)).map((region) => region.currency_code)
    : []

  const variantIdsByCurrency = new Map<string, Set<string>>()
  const expanded = requests.flatMap((request) =>
    (request.currency_code === null ? storeCurrencies : [request.currency_code]).map((currencyCode) => {
      const currency = currencyCode.toLowerCase()
      const ids = variantIdsByCurrency.get(currency) ?? new Set<string>()
      ids.add(request.variant_id)
      variantIdsByCurrency.set(currency, ids)
      return { ...request, currency_code: currency }
    })
  )

  const fromDate = istanbulDaysBefore(now, REFERENCE_PRICE_WINDOW_DAYS)
  const trackedByCurrency = new Map(
    await Promise.all(
      [...variantIdsByCurrency].map(
        async ([currency, variantIds]) =>
          [currency, await loadTrackedSnapshotDates(service, [...variantIds], currency, fromDate)] as const
      )
    )
  )

  const gapByVariantId = new Map<string, VariantGap>()
  for (const request of expanded) {
    const tracked = trackedByCurrency.get(request.currency_code)?.get(request.variant_id) ?? new Set<string>()
    const assessment = assessDiscountHistory(tracked, request.starts_at, now)
    if (assessment.missing_days > 0) {
      gapByVariantId.set(request.variant_id, mergeGap(gapByVariantId.get(request.variant_id), assessment))
    }
  }

  if (gapByVariantId.size === 0) {
    return []
  }
  return toProductGaps(query, gapByVariantId)
}

export async function assertDiscountHistory(
  container: MedusaContainer,
  requests: readonly VariantDiscountRequest[]
): Promise<void> {
  const gaps = await findDiscountHistoryGaps(container, requests)
  if (gaps.length > 0) {
    throw new DiscountReferenceHistoryError(gaps)
  }
}
