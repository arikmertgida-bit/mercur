import {
  parsePriceAmount,
  PRICE_LIST_IMPORT_MAX_FILE_BYTES,
  PRICE_LIST_IMPORT_MAX_ROWS,
} from "@mercurjs/types/price-list"

import {
  FORMULA_GUARD,
  FORMULA_TRIGGERS,
  PriceListCsvColumn,
  PriceListCsvDelimiter,
} from "./columns"

export const PriceListCsvErrorCode = {
  FILE_TOO_LARGE: "file_too_large",
  EMPTY_FILE: "empty_file",
  NO_ROWS: "no_rows",
  TOO_MANY_ROWS: "too_many_rows",
  MISSING_COLUMNS: "missing_columns",
  BROKEN_QUOTE: "broken_quote",
} as const

/** One data row as the import route takes it; `row` is the file's row number. */
export type PriceListCsvRow = {
  row: number
  variant_id?: string
  sku?: string
  currency_code: string
  amount: number | string
  min_quantity: string | null
  max_quantity: string | null
}

export type PriceListCsvResult =
  | { ok: true; rows: PriceListCsvRow[]; skipped: number }
  | {
      ok: false
      error:
        | typeof PriceListCsvErrorCode.FILE_TOO_LARGE
        | typeof PriceListCsvErrorCode.EMPTY_FILE
        | typeof PriceListCsvErrorCode.NO_ROWS
        | typeof PriceListCsvErrorCode.TOO_MANY_ROWS
    }
  | {
      ok: false
      error: typeof PriceListCsvErrorCode.MISSING_COLUMNS
      columns: PriceListCsvColumn[]
    }
  | { ok: false; error: typeof PriceListCsvErrorCode.BROKEN_QUOTE; row: number }

type Records =
  | { ok: true; records: string[][] }
  | { ok: false; row: number }

const QUOTE = '"'

/**
 * Excel saves "CSV UTF-8" with a BOM and plain "CSV" in the Windows code page;
 * for Turkish that is windows-1254. Text that is not valid UTF-8 is read as
 * windows-1254. The UTF-8 decoder drops a leading BOM.
 */
const decodeCsv = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1254").decode(bytes)
  }
}

/** The header line's more frequent separator: Excel uses `;` where the decimal mark is `,`. */
const detectDelimiter = (text: string): PriceListCsvDelimiter => {
  let semicolons = 0
  let commas = 0
  let quoted = false
  for (const char of text) {
    if (char === QUOTE) {
      quoted = !quoted
    } else if (!quoted && (char === "\n" || char === "\r")) {
      break
    } else if (!quoted && char === ";") {
      semicolons += 1
    } else if (!quoted && char === ",") {
      commas += 1
    }
  }
  return semicolons > commas ? ";" : ","
}

/**
 * RFC 4180: a quoted cell may hold the separator, line breaks and `""` for a
 * quote. Lines end in CRLF, LF or CR. A quote left open, or text after a
 * closing quote, is a broken file; its record number is returned.
 */
const splitRecords = (text: string, delimiter: PriceListCsvDelimiter): Records => {
  const records: string[][] = []
  let record: string[] = []
  let field = ""
  let quoted = false
  let closed = false

  const endField = (): void => {
    record.push(field)
    field = ""
    closed = false
  }
  const endRecord = (): void => {
    endField()
    records.push(record)
    record = []
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (quoted) {
      if (char !== QUOTE) {
        field += char
      } else if (text[i + 1] === QUOTE) {
        field += QUOTE
        i += 1
      } else {
        quoted = false
        closed = true
      }
      continue
    }

    if (char === delimiter) {
      endField()
    } else if (char === "\n" || char === "\r") {
      endRecord()
      if (char === "\r" && text[i + 1] === "\n") {
        i += 1
      }
    } else if (closed) {
      return { ok: false, row: records.length + 1 }
    } else if (char === QUOTE && field === "") {
      quoted = true
    } else {
      field += char
    }
  }

  if (quoted) {
    return { ok: false, row: records.length + 1 }
  }
  if (field !== "" || closed || record.length > 0) {
    endRecord()
  }
  return { ok: true, records }
}

/** Undoes the template's formula guard: `'=1+1` reads as `=1+1`. */
const unguard = (value: string): string =>
  value.startsWith(FORMULA_GUARD) && FORMULA_TRIGGERS.includes(value.charAt(1))
    ? value.slice(1)
    : value

const headerIndexes = (header: string[]): Map<string, number> => {
  const indexes = new Map<string, number>()
  header.forEach((name, index) => {
    const key = unguard(name).trim().toLowerCase()
    if (!indexes.has(key)) {
      indexes.set(key, index)
    }
  })
  return indexes
}

const missingColumns = (indexes: Map<string, number>): PriceListCsvColumn[] => {
  const missing: PriceListCsvColumn[] = []
  if (!indexes.has(PriceListCsvColumn.SKU) && !indexes.has(PriceListCsvColumn.VARIANT_ID)) {
    missing.push(PriceListCsvColumn.SKU)
  }
  for (const column of [PriceListCsvColumn.CURRENCY_CODE, PriceListCsvColumn.LIST_PRICE]) {
    if (!indexes.has(column)) {
      missing.push(column)
    }
  }
  return missing
}

/**
 * Reads a price-list CSV file into import rows. Rows without a list price
 * are skipped (counted in `skipped`); blank lines are ignored. Cell values
 * are checked again by the server, which answers per row.
 */
export const parsePriceListCsv = (bytes: Uint8Array): PriceListCsvResult => {
  if (bytes.length > PRICE_LIST_IMPORT_MAX_FILE_BYTES) {
    return { ok: false, error: PriceListCsvErrorCode.FILE_TOO_LARGE }
  }

  const text = decodeCsv(bytes)
  if (!text.trim()) {
    return { ok: false, error: PriceListCsvErrorCode.EMPTY_FILE }
  }

  const split = splitRecords(text, detectDelimiter(text))
  if (!split.ok) {
    return { ok: false, error: PriceListCsvErrorCode.BROKEN_QUOTE, row: split.row }
  }

  const [header = [], ...records] = split.records
  const indexes = headerIndexes(header)
  const missing = missingColumns(indexes)
  if (missing.length) {
    return { ok: false, error: PriceListCsvErrorCode.MISSING_COLUMNS, columns: missing }
  }

  const rows: PriceListCsvRow[] = []
  let skipped = 0

  for (const [index, cells] of records.entries()) {
    if (cells.every((cell) => !cell.trim())) {
      continue
    }
    const cell = (column: PriceListCsvColumn): string => {
      const at = indexes.get(column)
      return at === undefined ? "" : unguard(cells[at] ?? "").trim()
    }

    const listPrice = cell(PriceListCsvColumn.LIST_PRICE)
    if (!listPrice) {
      skipped += 1
      continue
    }
    if (rows.length === PRICE_LIST_IMPORT_MAX_ROWS) {
      return { ok: false, error: PriceListCsvErrorCode.TOO_MANY_ROWS }
    }

    const row: PriceListCsvRow = {
      row: index + 2,
      currency_code: cell(PriceListCsvColumn.CURRENCY_CODE).toLowerCase(),
      amount: parsePriceAmount(listPrice) ?? listPrice,
      min_quantity: cell(PriceListCsvColumn.MIN_QUANTITY) || null,
      max_quantity: cell(PriceListCsvColumn.MAX_QUANTITY) || null,
    }
    const sku = cell(PriceListCsvColumn.SKU)
    if (sku) {
      row.sku = sku
    }
    const variantId = cell(PriceListCsvColumn.VARIANT_ID)
    if (variantId) {
      row.variant_id = variantId
    }
    rows.push(row)
  }

  if (!rows.length) {
    return { ok: false, error: PriceListCsvErrorCode.NO_ROWS }
  }
  return { ok: true, rows, skipped }
}

/**
 * The separator a spreadsheet expects in this language: `;` where the
 * decimal mark is a comma (Turkish, German…), `,` elsewhere.
 */
export const csvDelimiterForLocale = (locale: string): PriceListCsvDelimiter => {
  try {
    const decimal = new Intl.NumberFormat(locale)
      .formatToParts(1.5)
      .find((part) => part.type === "decimal")?.value
    return decimal === "," ? ";" : ","
  } catch {
    return ","
  }
}
