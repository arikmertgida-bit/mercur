import type { Query } from "@medusajs/framework"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, PriceListStatus, PriceListType } from "@medusajs/framework/utils"
import { z } from "zod"

import { parseFirstRow, parseRows } from "../graph-schemas"
import { assertDiscountHistory } from "./check"

const DateLikeSchema = z.union([z.string(), z.date()])

export type PriceListDiscountState = {
  type: string
  status: string
  starts_at: Date | null
  ends_at: Date | null
  // Any rule (a customer group) narrows the list to some customers.
  has_audience: boolean
}

export type PriceListPriceRef = {
  variant_id: string
  currency_code: string
}

const StoredPriceListSchema = z.object({
  id: z.string(),
  type: z.string(),
  status: z.string(),
  starts_at: DateLikeSchema.nullable().optional(),
  ends_at: DateLikeSchema.nullable().optional(),
  price_list_rules: z
    .array(
      z.object({
        attribute: z.string(),
        value: z.union([z.string(), z.array(z.string())]).nullable().optional(),
      })
    )
    .nullable()
    .optional(),
})

const StoredListPriceSchema = z.object({
  currency_code: z.string(),
  price_set: z
    .object({ variant: z.object({ id: z.string() }).nullable().optional() })
    .nullable()
    .optional(),
})

export function toDate(value: string | Date | null | undefined): Date | null {
  return value ? new Date(value) : null
}

export function rulesHaveAudience(
  rules: Readonly<Record<string, readonly string[] | string | null | undefined>> | undefined
): boolean {
  return Object.values(rules ?? {}).some((value) =>
    Array.isArray(value) ? value.length > 0 : typeof value === "string" && value.length > 0
  )
}

// Only a sale everyone sees makes a price claim: an override replaces the
// price, a customer-group list is never shown as a discount (5g-1).
export function isPublicSale(state: PriceListDiscountState, now: Date): boolean {
  return (
    state.type === PriceListType.SALE &&
    state.status === PriceListStatus.ACTIVE &&
    !state.has_audience &&
    !(state.ends_at && state.ends_at.getTime() <= now.getTime())
  )
}

export async function loadPriceListState(query: Query, priceListId: string): Promise<PriceListDiscountState | null> {
  const { data } = await query.graph({
    entity: "price_list",
    fields: [
      "id",
      "type",
      "status",
      "starts_at",
      "ends_at",
      "price_list_rules.attribute",
      "price_list_rules.value",
    ],
    filters: { id: priceListId },
  })
  const list = parseFirstRow(StoredPriceListSchema, data)
  if (!list) {
    return null
  }
  return {
    type: list.type,
    status: list.status,
    starts_at: toDate(list.starts_at),
    ends_at: toDate(list.ends_at),
    has_audience: (list.price_list_rules ?? []).some((rule) =>
      Array.isArray(rule.value) ? rule.value.length > 0 : Boolean(rule.value)
    ),
  }
}

// Medusa's `price_set.prices` relation leaves price list prices out; the list
// is read from the price side (same trap as reference-price.ts).
export async function listPriceListPriceRefs(query: Query, priceListId: string): Promise<PriceListPriceRef[]> {
  const { data } = await query.graph({
    entity: "price",
    fields: ["currency_code", "price_set.variant.id"],
    filters: { price_list_id: priceListId },
  })
  return parseRows(StoredListPriceSchema, data).flatMap((price) => {
    const variantId = price.price_set?.variant?.id
    return variantId ? [{ variant_id: variantId, currency_code: price.currency_code }] : []
  })
}

// A price joins the sale when the list starts, or right away on a running list.
export async function assertPriceListPricesHistory(
  container: MedusaContainer,
  state: PriceListDiscountState,
  prices: readonly PriceListPriceRef[],
  now: Date = new Date()
): Promise<void> {
  if (prices.length === 0 || !isPublicSale(state, now)) {
    return
  }
  const startsAt = state.starts_at ?? now
  await assertDiscountHistory(
    container,
    prices.map((price) => ({
      variant_id: price.variant_id,
      currency_code: price.currency_code,
      starts_at: startsAt,
    }))
  )
}

export function resolveQuery(container: MedusaContainer): Query {
  return container.resolve<Query>(ContainerRegistrationKeys.QUERY)
}
