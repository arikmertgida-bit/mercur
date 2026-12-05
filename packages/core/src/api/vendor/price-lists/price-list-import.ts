import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN } from "@medusajs/framework/utils"
import {
  HttpTypes,
  parsePriceAmount,
  parsePriceQuantity,
  PriceListImportErrorCode,
  PriceListImportRowStatus,
} from "@mercurjs/types"
import { z } from "zod"

import { GraphBigNumberSchema, parseGraphRows } from "../../../utils/graph-rows"
import { getSellerVisibleProductIds } from "../products/helpers"
import { getStoreCurrencyCodes } from "../../utils/price-list-prices"
import { VendorImportPriceListPriceRowType } from "./validators"

type ImportRowResult = HttpTypes.VendorPriceListImportRowResult

export type PriceListImportCreate = {
  variant_id: string
  currency_code: string
  amount: number
  min_quantity: number | null
  max_quantity: number | null
}

export type PriceListImportUpdate = PriceListImportCreate & { id: string }

export type PriceListImportPlan = {
  response: HttpTypes.VendorPriceListImportResponse
  create: PriceListImportCreate[]
  update: PriceListImportUpdate[]
}

type VariantRef = { by: "id" | "sku"; value: string }

type CheckedRow = {
  row: number
  ref: VariantRef
  currency_code: string
  amount: number
  min_quantity: number | null
  max_quantity: number | null
}

type MatchedVariant = { id: string; sku: string | null }

type ListPrice = {
  id: string
  amount: number
}

const VariantRowSchema = z.object({
  id: z.string(),
  sku: z.string().nullish(),
  product_id: z.string().nullish(),
})

const ListPriceRowSchema = z.object({
  id: z.string(),
  amount: GraphBigNumberSchema,
  currency_code: z.string(),
  min_quantity: GraphBigNumberSchema.nullish(),
  max_quantity: GraphBigNumberSchema.nullish(),
  rules_count: z.number().nullish(),
  price_set: z
    .object({ variant: z.object({ id: z.string() }).nullish() })
    .nullish(),
})

const toNumber = (value: Parameters<typeof MathBN.convert>[0]): number =>
  MathBN.convert(value).toNumber()

const optionalNumber = (
  value: Parameters<typeof MathBN.convert>[0] | null | undefined
): number | null =>
  value === null || value === undefined ? null : toNumber(value)

const priceKey = (
  variantId: string,
  currencyCode: string,
  min: number | null,
  max: number | null
): string => `${variantId}|${currencyCode}|${min ?? ""}|${max ?? ""}`

const sameAmount = (a: number, b: number): boolean =>
  Math.round(a * 100) === Math.round(b * 100)

const errorRow = (
  row: number,
  code: PriceListImportErrorCode
): ImportRowResult => ({ row, status: PriceListImportRowStatus.ERROR, code })

/**
 * Checks the cells of one row. Returns the row ready to match, or its error
 * code; the variant itself is looked up afterwards for all rows at once.
 */
const checkRow = (
  input: VendorImportPriceListPriceRowType,
  storeCurrencies: Set<string>
): CheckedRow | PriceListImportErrorCode => {
  const variantId = input.variant_id?.trim()
  const sku = input.sku?.trim()
  const ref: VariantRef | null = variantId
    ? { by: "id", value: variantId }
    : sku
      ? { by: "sku", value: sku }
      : null
  if (!ref) {
    return PriceListImportErrorCode.VARIANT_REQUIRED
  }

  const currencyCode = input.currency_code.trim().toLowerCase()
  if (!currencyCode) {
    return PriceListImportErrorCode.CURRENCY_REQUIRED
  }
  if (!storeCurrencies.has(currencyCode)) {
    return PriceListImportErrorCode.CURRENCY_NOT_SUPPORTED
  }

  const amount = parsePriceAmount(input.amount)
  if (amount === null) {
    return PriceListImportErrorCode.INVALID_AMOUNT
  }

  const min = parsePriceQuantity(input.min_quantity)
  const max = parsePriceQuantity(input.max_quantity)
  if (min === undefined || max === undefined) {
    return PriceListImportErrorCode.INVALID_QUANTITY
  }
  if (min !== null && max !== null && min > max) {
    return PriceListImportErrorCode.QUANTITY_RANGE
  }

  return {
    row: input.row,
    ref,
    currency_code: currencyCode,
    amount,
    min_quantity: min,
    max_quantity: max,
  }
}

/**
 * The seller's own variants among the ids and SKUs named in the file. A
 * variant of another store is left out exactly like a missing one.
 */
const findSellerVariants = async (
  scope: MedusaContainer,
  sellerId: string,
  rows: CheckedRow[]
): Promise<{
  byId: Map<string, MatchedVariant>
  bySku: Map<string, MatchedVariant>
}> => {
  const ids = new Set<string>()
  const skus = new Set<string>()
  for (const { ref } of rows) {
    if (ref.by === "id") {
      ids.add(ref.value)
    } else {
      skus.add(ref.value)
    }
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const fields = ["id", "sku", "product_id"]
  const [byIdRows, bySkuRows, visibleProductIds] = await Promise.all([
    ids.size
      ? query.graph({
          entity: "product_variant",
          fields,
          filters: { id: Array.from(ids) },
        })
      : Promise.resolve({ data: [] }),
    skus.size
      ? query.graph({
          entity: "product_variant",
          fields,
          filters: { sku: Array.from(skus) },
        })
      : Promise.resolve({ data: [] }),
    getSellerVisibleProductIds(scope, sellerId),
  ])

  const visible = new Set(visibleProductIds)
  const own = <TRow,>(data: readonly TRow[]): MatchedVariant[] =>
    parseGraphRows(VariantRowSchema, data)
      .filter((variant) => !!variant.product_id && visible.has(variant.product_id))
      .map((variant) => ({ id: variant.id, sku: variant.sku ?? null }))

  const byId = new Map<string, MatchedVariant>()
  for (const variant of own(byIdRows.data)) {
    byId.set(variant.id, variant)
  }
  const bySku = new Map<string, MatchedVariant>()
  for (const variant of own(bySkuRows.data)) {
    if (variant.sku) {
      bySku.set(variant.sku, variant)
    }
  }

  return { byId, bySku }
}

/**
 * The list's prices that the import may update: those without rules. A
 * region price (a `region_id` rule) is left to the price grid.
 */
const listRulelessPrices = async (
  scope: MedusaContainer,
  priceListId: string
): Promise<Map<string, ListPrice>> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "price",
    fields: [
      "id",
      "amount",
      "currency_code",
      "min_quantity",
      "max_quantity",
      "rules_count",
      "price_set.variant.id",
    ],
    filters: { price_list_id: priceListId },
  })

  const prices = new Map<string, ListPrice>()
  for (const price of parseGraphRows(ListPriceRowSchema, data)) {
    const variantId = price.price_set?.variant?.id
    if (!variantId || (price.rules_count ?? 0) > 0) {
      continue
    }
    const key = priceKey(
      variantId,
      price.currency_code.toLowerCase(),
      optionalNumber(price.min_quantity),
      optionalNumber(price.max_quantity)
    )
    if (!prices.has(key)) {
      prices.set(key, { id: price.id, amount: toNumber(price.amount) })
    }
  }
  return prices
}

const summarize = (
  rows: ImportRowResult[]
): HttpTypes.VendorPriceListImportResponse["summary"] => {
  const summary = { total: rows.length, create: 0, update: 0, unchanged: 0, error: 0 }
  for (const { status } of rows) {
    summary[status] += 1
  }
  return summary
}

/**
 * Plans a price-list import: every row's outcome and the prices to create
 * or update. Writes nothing. Prices of the list that the file does not name
 * are not touched.
 */
export const planPriceListImport = async (
  scope: MedusaContainer,
  input: {
    sellerId: string
    priceListId: string
    rows: VendorImportPriceListPriceRowType[]
  }
): Promise<PriceListImportPlan> => {
  const storeCurrencies = await getStoreCurrencyCodes(scope)
  const checked = input.rows.map((row) => checkRow(row, storeCurrencies))
  const valid = checked.filter((row): row is CheckedRow => typeof row !== "string")

  const [{ byId, bySku }, existing] = await Promise.all([
    findSellerVariants(scope, input.sellerId, valid),
    listRulelessPrices(scope, input.priceListId),
  ])

  const seen = new Set<string>()
  const create: PriceListImportCreate[] = []
  const update: PriceListImportUpdate[] = []

  const rows = checked.map((row, index): ImportRowResult => {
    if (typeof row === "string") {
      return errorRow(input.rows[index].row, row)
    }

    const variant = (row.ref.by === "id" ? byId : bySku).get(row.ref.value)
    if (!variant) {
      return errorRow(row.row, PriceListImportErrorCode.VARIANT_NOT_FOUND)
    }

    const key = priceKey(variant.id, row.currency_code, row.min_quantity, row.max_quantity)
    if (seen.has(key)) {
      return errorRow(row.row, PriceListImportErrorCode.DUPLICATE_ROW)
    }
    seen.add(key)

    const price: PriceListImportCreate = {
      variant_id: variant.id,
      currency_code: row.currency_code,
      amount: row.amount,
      min_quantity: row.min_quantity,
      max_quantity: row.max_quantity,
    }
    const match = { row: row.row, variant_id: variant.id, sku: variant.sku }
    const current = existing.get(key)

    if (!current) {
      create.push(price)
      return { ...match, status: PriceListImportRowStatus.CREATE }
    }
    if (sameAmount(current.amount, row.amount)) {
      return {
        ...match,
        status: PriceListImportRowStatus.UNCHANGED,
        current_amount: current.amount,
      }
    }
    update.push({ ...price, id: current.id })
    return {
      ...match,
      status: PriceListImportRowStatus.UPDATE,
      current_amount: current.amount,
    }
  })

  return { response: { rows, summary: summarize(rows) }, create, update }
}
