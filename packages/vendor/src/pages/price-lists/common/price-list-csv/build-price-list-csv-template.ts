import {
  FORMULA_GUARD,
  FORMULA_TRIGGERS,
  PRICE_LIST_CSV_COLUMNS,
  PriceListCsvColumn,
  PriceListCsvDelimiter,
} from "./columns"

/** One of the seller's variants in the template; `list_price` is the list's current price. */
export type PriceListCsvTemplateRow = {
  sku: string | null
  variant_id: string
  product: string
  variant: string
  currency_code: string
  regular_price: number | null
  list_price: number | null
  min_quantity: number | null
  max_quantity: number | null
}

const BOM = "﻿"
const LINE_END = "\r\n"
const NEEDS_QUOTES = /[";,\r\n]/

const formatNumber = (
  value: number | null,
  delimiter: PriceListCsvDelimiter
): string => {
  if (value === null) {
    return ""
  }
  const text = String(value)
  return delimiter === ";" ? text.replace(".", ",") : text
}

/**
 * A text cell as a spreadsheet must read it: a leading `=`, `+`, `-`, `@`,
 * tab or CR gets `'` so it is not run as a formula, and a cell holding the
 * separator, a quote or a line break is quoted with `""` for each quote.
 */
const escapeCell = (value: string): string => {
  const guarded = FORMULA_TRIGGERS.includes(value.charAt(0))
    ? `${FORMULA_GUARD}${value}`
    : value
  return NEEDS_QUOTES.test(guarded)
    ? `"${guarded.replace(/"/g, '""')}"`
    : guarded
}

const cellOf = (
  row: PriceListCsvTemplateRow,
  column: PriceListCsvColumn,
  delimiter: PriceListCsvDelimiter
): string => {
  switch (column) {
    case PriceListCsvColumn.SKU:
      return escapeCell(row.sku ?? "")
    case PriceListCsvColumn.VARIANT_ID:
      return escapeCell(row.variant_id)
    case PriceListCsvColumn.PRODUCT:
      return escapeCell(row.product)
    case PriceListCsvColumn.VARIANT:
      return escapeCell(row.variant)
    case PriceListCsvColumn.CURRENCY_CODE:
      return escapeCell(row.currency_code)
    case PriceListCsvColumn.REGULAR_PRICE:
      return formatNumber(row.regular_price, delimiter)
    case PriceListCsvColumn.LIST_PRICE:
      return formatNumber(row.list_price, delimiter)
    case PriceListCsvColumn.MIN_QUANTITY:
      return formatNumber(row.min_quantity, delimiter)
    case PriceListCsvColumn.MAX_QUANTITY:
      return formatNumber(row.max_quantity, delimiter)
  }
}

/**
 * The price-list template: UTF-8 with a BOM (Excel then reads Turkish
 * letters correctly), the fixed technical header, one line per row.
 */
export const buildPriceListCsvTemplate = (
  rows: PriceListCsvTemplateRow[],
  delimiter: PriceListCsvDelimiter
): string => {
  const lines = [
    PRICE_LIST_CSV_COLUMNS.join(delimiter),
    ...rows.map((row) =>
      PRICE_LIST_CSV_COLUMNS.map((column) => cellOf(row, column, delimiter)).join(delimiter)
    ),
  ]
  return `${BOM}${lines.join(LINE_END)}${LINE_END}`
}
