import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { isValidPriceAmount, isValidPriceQuantity } from "@mercurjs/types"
import { z } from "zod"

import { parseGraphRows } from "../../utils/graph-rows"
import {
  PRICE_AMOUNT_INVALID_MESSAGE,
  PRICE_CURRENCY_NOT_SUPPORTED_CODE,
  PRICE_QUANTITY_INVALID_MESSAGE,
  PRICE_QUANTITY_RANGE_MESSAGE,
  priceCurrencyNotSupportedMessage,
} from "./price-list-price-messages"

// One rule for every price-list price, seller's or operator's: above zero
// with at most two decimals, quantity bounds whole numbers from one, the
// lower bound not above the upper one, and a currency the store sells in.
export const PriceListPriceAmountSchema = z
  .number()
  .refine(isValidPriceAmount, {
    message: PRICE_AMOUNT_INVALID_MESSAGE,
  })

export const PriceListPriceQuantitySchema = z
  .number()
  .refine(isValidPriceQuantity, {
    message: PRICE_QUANTITY_INVALID_MESSAGE,
  })

type QuantityRange = {
  min_quantity?: number | null
  max_quantity?: number | null
}

export const isQuantityRangeOrdered = ({
  min_quantity,
  max_quantity,
}: QuantityRange): boolean =>
  min_quantity === null ||
  min_quantity === undefined ||
  max_quantity === null ||
  max_quantity === undefined ||
  min_quantity <= max_quantity

export const quantityRangeIssue = {
  message: PRICE_QUANTITY_RANGE_MESSAGE,
  path: ["min_quantity"],
}

const StoreCurrenciesRowSchema = z.object({
  supported_currencies: z
    .array(z.object({ currency_code: z.string() }))
    .nullish(),
})

/** The currencies the marketplace sells in, lower case. */
export const getStoreCurrencyCodes = async (
  scope: MedusaContainer
): Promise<Set<string>> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "store",
    fields: ["supported_currencies.currency_code"],
  })

  const codes = new Set<string>()
  for (const store of parseGraphRows(StoreCurrenciesRowSchema, data)) {
    for (const { currency_code } of store.supported_currencies ?? []) {
      codes.add(currency_code.toLowerCase())
    }
  }
  return codes
}

/**
 * A list price must be in one of the store's currencies: any other code is
 * stored by Medusa as given and never applies to a cart.
 */
export const validateStoreCurrencies = async (
  scope: MedusaContainer,
  currencyCodes: string[]
): Promise<void> => {
  const codes = Array.from(new Set(currencyCodes))
  if (!codes.length) {
    return
  }

  const supported = await getStoreCurrencyCodes(scope)
  const unsupported = codes.find((code) => !supported.has(code.toLowerCase()))

  if (unsupported) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      priceCurrencyNotSupportedMessage(unsupported),
      PRICE_CURRENCY_NOT_SUPPORTED_CODE
    )
  }
}

const CurrencyEntrySchema = z.object({ currency_code: z.string().optional() })
const PriceCurrenciesBodySchema = z.object({
  prices: z.array(CurrencyEntrySchema).optional(),
  create: z.array(CurrencyEntrySchema).optional(),
  update: z.array(CurrencyEntrySchema).optional(),
})

/**
 * Rejects a price in a currency the store does not sell in (400). Runs after
 * the route's body validator, on `prices`, `create` and `update`.
 */
export const requireStoreCurrencies = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  try {
    const body = PriceCurrenciesBodySchema.parse(req.validatedBody)
    const codes = [
      ...(body.prices ?? []),
      ...(body.create ?? []),
      ...(body.update ?? []),
    ].flatMap(({ currency_code }) => (currency_code ? [currency_code] : []))
    await validateStoreCurrencies(req.scope, codes)
    return next()
  } catch (error) {
    return next(error)
  }
}

const PriceCheckSchema = z
  .object({
    amount: PriceListPriceAmountSchema.optional(),
    min_quantity: PriceListPriceQuantitySchema.nullish(),
    max_quantity: PriceListPriceQuantitySchema.nullish(),
  })
  .refine(isQuantityRangeOrdered, quantityRangeIssue)

const PriceChecksBodySchema = z.object({
  prices: z.array(PriceCheckSchema).optional(),
  create: z.array(PriceCheckSchema).optional(),
  update: z.array(PriceCheckSchema).optional(),
})

/**
 * Applies the price rule to a body Medusa's own validator has already
 * accepted (the admin routes keep Medusa's schemas, whose amount and
 * quantities are any number). The 400 reads as the vendor route's.
 */
export const requireValidPriceListPrices = (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const result = PriceChecksBodySchema.safeParse(req.validatedBody)
  if (result.success) {
    return next()
  }

  const message = result.error.issues
    .slice(0, 3)
    .map((issue) => issue.message)
    .join("; ")
  return next(
    new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid request: ${message}`
    )
  )
}
