import { z } from "zod"
import {
  createFindParams,
  createOperatorMap,
  createSelectParams,
} from "@medusajs/medusa/api/utils/validators"
import {
  isValidPriceAmount,
  isValidPriceQuantity,
  PRICE_LIST_IMPORT_MAX_ROWS,
} from "@mercurjs/types"

// The values of Medusa's `PriceListStatus` / `PriceListType`, listed as
// literals so the typed client accepts plain strings (`z.nativeEnum` would
// make the request types the nominal enums).
const PriceListStatusSchema = z.enum(["active", "draft"])
const PriceListTypeSchema = z.enum(["sale", "override"])

export type VendorGetPriceListParamsType = z.infer<
  typeof VendorGetPriceListParams
>
export const VendorGetPriceListParams = createSelectParams()

export type VendorGetPriceListsParamsType = z.infer<
  typeof VendorGetPriceListsParams
>
export const VendorGetPriceListsParams = createFindParams({
  offset: 0,
  limit: 50,
}).merge(
  z.object({
    q: z.string().optional(),
    id: z.union([z.string(), z.array(z.string())]).optional(),
    type: z.array(PriceListTypeSchema).optional(),
    starts_at: createOperatorMap().optional(),
    ends_at: createOperatorMap().optional(),
    created_at: createOperatorMap().optional(),
    updated_at: createOperatorMap().optional(),
    status: z.array(PriceListStatusSchema).optional(),
  })
)

// Prices on a seller's list: above zero with at most two decimals, quantity
// bounds whole numbers from one, the lower bound not above the upper one.
// The currency must also be one of the store's (`requireStoreCurrencies`).
const PriceAmountSchema = z.number().refine(isValidPriceAmount, {
  message: "Amount must be greater than 0 with at most 2 decimals",
})
const PriceQuantitySchema = z.number().refine(isValidPriceQuantity, {
  message: "Quantity must be a whole number of at least 1",
})
const CurrencyCodeSchema = z.string().trim().toLowerCase().min(1)

type QuantityRange = {
  min_quantity?: number | null
  max_quantity?: number | null
}

const isQuantityRangeOrdered = ({
  min_quantity,
  max_quantity,
}: QuantityRange): boolean =>
  min_quantity === null ||
  min_quantity === undefined ||
  max_quantity === null ||
  max_quantity === undefined ||
  min_quantity <= max_quantity

const quantityRangeIssue = {
  message: "min_quantity cannot be greater than max_quantity",
  path: ["min_quantity"],
}

export type VendorCreatePriceListPriceType = z.infer<
  typeof VendorCreatePriceListPrice
>
export const VendorCreatePriceListPrice = z
  .object({
    currency_code: CurrencyCodeSchema,
    amount: PriceAmountSchema,
    variant_id: z.string(),
    min_quantity: PriceQuantitySchema.nullish(),
    max_quantity: PriceQuantitySchema.nullish(),
    rules: z.record(z.string(), z.string()).optional(),
  })
  .refine(isQuantityRangeOrdered, quantityRangeIssue)

export type VendorUpdatePriceListPriceType = z.infer<
  typeof VendorUpdatePriceListPrice
>
export const VendorUpdatePriceListPrice = z
  .object({
    id: z.string(),
    currency_code: CurrencyCodeSchema.optional(),
    amount: PriceAmountSchema.optional(),
    variant_id: z.string(),
    min_quantity: PriceQuantitySchema.nullish(),
    max_quantity: PriceQuantitySchema.nullish(),
    rules: z.record(z.string(), z.string()).optional(),
  })
  .refine(isQuantityRangeOrdered, quantityRangeIssue)

export type VendorGetPriceListPricesParamsType = z.infer<
  typeof VendorGetPriceListPricesParams
>
export const VendorGetPriceListPricesParams = createFindParams({
  offset: 0,
  limit: 50,
})

export type VendorGetPriceListProductsParamsType = z.infer<
  typeof VendorGetPriceListProductsParams
>
export const VendorGetPriceListProductsParams = createFindParams({
  offset: 0,
  limit: 10,
}).merge(
  z.object({
    q: z.string().optional(),
    order: z.string().optional(),
  })
)

export type VendorCreatePriceListType = z.infer<typeof VendorCreatePriceList>
export const VendorCreatePriceList = z.object({
  title: z.string(),
  description: z.string(),
  starts_at: z.string().nullish(),
  ends_at: z.string().nullish(),
  status: PriceListStatusSchema.optional(),
  type: PriceListTypeSchema.optional(),
  rules: z.record(z.string(), z.array(z.string())).optional(),
  prices: z.array(VendorCreatePriceListPrice).optional(),
})

export type VendorUpdatePriceListType = z.infer<typeof VendorUpdatePriceList>
export const VendorUpdatePriceList = z.object({
  title: z.string().optional(),
  description: z.string().nullish(),
  starts_at: z.string().nullish(),
  ends_at: z.string().nullish(),
  status: PriceListStatusSchema.optional(),
  type: PriceListTypeSchema.optional(),
  rules: z.record(z.string(), z.array(z.string())).optional(),
})

// A row as the panel read it from the file. Its cells are checked one by one
// in `resolvePriceListImport`, so a broken cell is that row's error instead of
// a rejected request.
const ImportCellSchema = z.union([z.number(), z.string()])

export const VendorImportPriceListPriceRow = z.object({
  row: z.number().int().positive(),
  variant_id: z.string().optional(),
  sku: z.string().optional(),
  currency_code: z.string(),
  amount: ImportCellSchema,
  min_quantity: ImportCellSchema.nullish(),
  max_quantity: ImportCellSchema.nullish(),
})

export type VendorImportPriceListPriceRowType = z.infer<
  typeof VendorImportPriceListPriceRow
>

export type VendorImportPriceListPricesType = z.infer<
  typeof VendorImportPriceListPrices
>
export const VendorImportPriceListPrices = z.object({
  rows: z
    .array(VendorImportPriceListPriceRow)
    .min(1)
    .max(PRICE_LIST_IMPORT_MAX_ROWS),
  dry_run: z.boolean(),
})
