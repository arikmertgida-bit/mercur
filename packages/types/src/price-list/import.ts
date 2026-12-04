/**
 * Price-list bulk import (vendor). The panel reads the CSV file and sends
 * its rows as JSON; the server checks every row again and answers per row.
 */
export const PRICE_LIST_IMPORT_MAX_ROWS = 5000
export const PRICE_LIST_IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024

export const PriceListImportRowStatus = {
  CREATE: "create",
  UPDATE: "update",
  UNCHANGED: "unchanged",
  ERROR: "error",
} as const

export type PriceListImportRowStatus =
  (typeof PriceListImportRowStatus)[keyof typeof PriceListImportRowStatus]

/**
 * Row error codes, translated by the panel. A variant that is missing and a
 * variant of another store share `VARIANT_NOT_FOUND`, so no other store's
 * records can be probed.
 */
export const PriceListImportErrorCode = {
  VARIANT_REQUIRED: "variant_required",
  VARIANT_NOT_FOUND: "variant_not_found",
  CURRENCY_REQUIRED: "currency_required",
  CURRENCY_NOT_SUPPORTED: "currency_not_supported",
  INVALID_AMOUNT: "invalid_amount",
  INVALID_QUANTITY: "invalid_quantity",
  QUANTITY_RANGE: "quantity_range",
  DUPLICATE_ROW: "duplicate_row",
} as const

export type PriceListImportErrorCode =
  (typeof PriceListImportErrorCode)[keyof typeof PriceListImportErrorCode]

const AMOUNT_TEXT = /^\d+(?:[.,]\d{1,2})?$/
const QUANTITY_TEXT = /^\d+$/

/**
 * A list price is above zero with at most two decimals. The same rule guards
 * the price-list routes and the bulk import.
 */
export const isValidPriceAmount = (amount: number): boolean => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return false
  }
  const cents = amount * 100
  return Math.abs(cents - Math.round(cents)) < 1e-6
}

/** A quantity bound is a whole number of at least one. */
export const isValidPriceQuantity = (quantity: number): boolean =>
  Number.isSafeInteger(quantity) && quantity >= 1

/**
 * Reads a list price as written in a spreadsheet: `149,90` or `149.90`.
 * A thousands separator (`1.234,50`, `1 234`) is not accepted: `1.234` would
 * otherwise read as either 1.234 or 1234. Returns null when invalid.
 */
export const parsePriceAmount = (value: number | string): number | null => {
  if (typeof value === "number") {
    return isValidPriceAmount(value) ? value : null
  }
  const text = value.trim()
  if (!AMOUNT_TEXT.test(text)) {
    return null
  }
  const amount = Number(text.replace(",", "."))
  return isValidPriceAmount(amount) ? amount : null
}

/**
 * Reads an optional quantity bound. An empty cell is no bound (`null`);
 * `undefined` is returned for a value that is not a whole number ≥ 1.
 */
export const parsePriceQuantity = (
  value: number | string | null | undefined
): number | null | undefined => {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === "number") {
    return isValidPriceQuantity(value) ? value : undefined
  }
  const text = value.trim()
  if (!text) {
    return null
  }
  if (!QUANTITY_TEXT.test(text)) {
    return undefined
  }
  const quantity = Number(text)
  return isValidPriceQuantity(quantity) ? quantity : undefined
}
