/**
 * Column names of the price-list CSV file. They are technical names, the
 * same in every language; the panel shows them translated.
 */
export const PriceListCsvColumn = {
  SKU: "sku",
  VARIANT_ID: "variant_id",
  PRODUCT: "product",
  VARIANT: "variant",
  CURRENCY_CODE: "currency_code",
  REGULAR_PRICE: "regular_price",
  LIST_PRICE: "list_price",
  MIN_QUANTITY: "min_quantity",
  MAX_QUANTITY: "max_quantity",
} as const

export type PriceListCsvColumn =
  (typeof PriceListCsvColumn)[keyof typeof PriceListCsvColumn]

export const PRICE_LIST_CSV_COLUMNS: readonly PriceListCsvColumn[] = [
  PriceListCsvColumn.SKU,
  PriceListCsvColumn.VARIANT_ID,
  PriceListCsvColumn.PRODUCT,
  PriceListCsvColumn.VARIANT,
  PriceListCsvColumn.CURRENCY_CODE,
  PriceListCsvColumn.REGULAR_PRICE,
  PriceListCsvColumn.LIST_PRICE,
  PriceListCsvColumn.MIN_QUANTITY,
  PriceListCsvColumn.MAX_QUANTITY,
]

export type PriceListCsvDelimiter = "," | ";"

/**
 * The template prefixes a cell starting with one of these with `'`, so a
 * spreadsheet shows it as text instead of running it as a formula.
 */
export const FORMULA_TRIGGERS: readonly string[] = ["=", "+", "-", "@", "\t", "\r"]

export const FORMULA_GUARD = "'"
