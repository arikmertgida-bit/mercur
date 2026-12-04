import { describe, expect, it } from "vitest"

import {
  csvDelimiterForLocale,
  parsePriceListCsv,
  PriceListCsvErrorCode,
} from "../parse-price-list-csv"
import { buildPriceListCsvTemplate } from "../build-price-list-csv-template"

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

const withBom = (text: string): Uint8Array => {
  const body = utf8(text)
  const bytes = new Uint8Array(body.length + 3)
  bytes.set([0xef, 0xbb, 0xbf])
  bytes.set(body, 3)
  return bytes
}

// windows-1254 (Turkish) for the letters a Turkish Excel writes outside ASCII.
const CP1254: Record<string, number> = {
  ş: 0xfe,
  Ş: 0xde,
  ğ: 0xf0,
  Ğ: 0xd0,
  ı: 0xfd,
  İ: 0xdd,
  ü: 0xfc,
  Ü: 0xdc,
  ö: 0xf6,
  Ö: 0xd6,
  ç: 0xe7,
  Ç: 0xc7,
}

const cp1254 = (text: string): Uint8Array =>
  Uint8Array.from(Array.from(text), (char) => CP1254[char] ?? char.charCodeAt(0))

const HEADER = "sku,variant_id,product,variant,currency_code,regular_price,list_price,min_quantity,max_quantity"

describe("parsePriceListCsv", () => {
  it("reads a comma separated UTF-8 file with a BOM", () => {
    const result = parsePriceListCsv(
      withBom(`${HEADER}\nPL-A,,Çay,Default,try,120,99.90,,\nPL-B,variant_1,Kahve,Büyük,TRY,200,150,2,10\n`)
    )

    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [
        { row: 2, sku: "PL-A", currency_code: "try", amount: 99.9, min_quantity: null, max_quantity: null },
        {
          row: 3,
          sku: "PL-B",
          variant_id: "variant_1",
          currency_code: "try",
          amount: 150,
          min_quantity: "2",
          max_quantity: "10",
        },
      ],
    })
  })

  it("reads a UTF-8 file without a BOM", () => {
    const result = parsePriceListCsv(utf8(`sku,currency_code,list_price\nŞAL-1,try,10\n`))
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [{ row: 2, sku: "ŞAL-1", currency_code: "try", amount: 10, min_quantity: null, max_quantity: null }],
    })
  })

  it("falls back to windows-1254 for a Turkish Excel export", () => {
    const result = parsePriceListCsv(
      cp1254(`sku;currency_code;list_price\r\nŞAL-İĞÜÖÇış;TRY;149,90\r\n`)
    )
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [
        { row: 2, sku: "ŞAL-İĞÜÖÇış", currency_code: "try", amount: 149.9, min_quantity: null, max_quantity: null },
      ],
    })
  })

  it("reads Excel's semicolon export with decimal commas and CRLF", () => {
    const result = parsePriceListCsv(
      withBom(
        "sku;variant_id;product;variant;currency_code;regular_price;list_price;min_quantity;max_quantity\r\n" +
          "PL-A;;Çay;Default;TRY;120,00;99,90;;\r\n" +
          "PL-B;;Kahve;Default;TRY;200;1.234,50;;\r\n"
      )
    )
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [
        { row: 2, sku: "PL-A", currency_code: "try", amount: 99.9, min_quantity: null, max_quantity: null },
        // A thousands separator is not read: the server reports the row.
        { row: 3, sku: "PL-B", currency_code: "try", amount: "1.234,50", min_quantity: null, max_quantity: null },
      ],
    })
  })

  it("follows RFC 4180 quoting and keeps the record number after a multi-line cell", () => {
    const result = parsePriceListCsv(
      utf8(
        `sku,product,currency_code,list_price\r\n` +
          `"PL ""A""","Çay, siyah\r\nikinci satır",try,"10,5"\n` +
          `PL-B,Kahve,try,20\r` +
          `PL-C,"",try,30`
      )
    )
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [
        { row: 2, sku: 'PL "A"', currency_code: "try", amount: 10.5, min_quantity: null, max_quantity: null },
        { row: 3, sku: "PL-B", currency_code: "try", amount: 20, min_quantity: null, max_quantity: null },
        { row: 4, sku: "PL-C", currency_code: "try", amount: 30, min_quantity: null, max_quantity: null },
      ],
    })
  })

  it("matches header names regardless of case and spacing, and ignores other columns", () => {
    const result = parsePriceListCsv(utf8(` SKU ;Not;Currency_Code; LIST_PRICE \nPL-A;x;try;5\n`))
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      rows: [{ row: 2, sku: "PL-A", currency_code: "try", amount: 5, min_quantity: null, max_quantity: null }],
    })
  })

  it("skips rows without a list price and blank lines, counting the skipped ones", () => {
    const result = parsePriceListCsv(
      utf8(`sku,currency_code,list_price\nPL-A,try,\n\n,,\nPL-B,try,7\n`)
    )
    expect(result).toEqual({
      ok: true,
      skipped: 1,
      rows: [{ row: 5, sku: "PL-B", currency_code: "try", amount: 7, min_quantity: null, max_quantity: null }],
    })
  })

  it("undoes the template's formula guard", () => {
    const result = parsePriceListCsv(utf8(`sku,currency_code,list_price\n'=1+1,try,5\n'-X,try,6\n`))
    expect(result.ok && result.rows.map((row) => row.sku)).toEqual(["=1+1", "-X"])
  })

  it("rejects a file over 2 MB", () => {
    const result = parsePriceListCsv(new Uint8Array(2 * 1024 * 1024 + 1))
    expect(result).toEqual({ ok: false, error: PriceListCsvErrorCode.FILE_TOO_LARGE })
  })

  it("rejects more than 5000 rows and accepts 5000", () => {
    const file = (count: number) =>
      utf8(
        `sku,currency_code,list_price,min_quantity\n` +
          Array.from({ length: count }, (_, i) => `PL-A,try,5,${i + 1}`).join("\n")
      )
    expect(parsePriceListCsv(file(5001))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.TOO_MANY_ROWS,
    })
    const max = parsePriceListCsv(file(5000))
    expect(max.ok && max.rows.length).toEqual(5000)
    expect(max.ok && max.rows[4999].row).toEqual(5001)
  })

  it("rejects an empty file, a header without rows and missing columns", () => {
    expect(parsePriceListCsv(utf8(""))).toEqual({ ok: false, error: PriceListCsvErrorCode.EMPTY_FILE })
    expect(parsePriceListCsv(withBom(" \r\n"))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.EMPTY_FILE,
    })
    expect(parsePriceListCsv(utf8(`sku,currency_code,list_price\r\n`))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.NO_ROWS,
    })
    expect(parsePriceListCsv(utf8(`product,currency_code\nÇay,try\n`))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.MISSING_COLUMNS,
      columns: ["sku", "list_price"],
    })
  })

  it("rejects a broken quote with its record number", () => {
    expect(parsePriceListCsv(utf8(`sku,currency_code,list_price\nPL-A,try,5\n"PL-B,try,5\n`))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.BROKEN_QUOTE,
      row: 3,
    })
    expect(parsePriceListCsv(utf8(`sku,currency_code,list_price\n"PL"A,try,5\n`))).toEqual({
      ok: false,
      error: PriceListCsvErrorCode.BROKEN_QUOTE,
      row: 2,
    })
  })
})

describe("buildPriceListCsvTemplate", () => {
  const row = {
    sku: "PL-A",
    variant_id: "variant_1",
    product: "Çay",
    variant: "Default",
    currency_code: "try",
    regular_price: 120,
    list_price: 99.9,
    min_quantity: null,
    max_quantity: null,
  }

  it("starts with a UTF-8 BOM and the fixed header, rows separated by CRLF", () => {
    const csv = buildPriceListCsvTemplate([row], ";")
    expect(csv).toEqual(
      "﻿sku;variant_id;product;variant;currency_code;regular_price;list_price;min_quantity;max_quantity\r\n" +
        "PL-A;variant_1;Çay;Default;try;120;99,9;;\r\n"
    )
  })

  it("writes decimal points with a comma separator", () => {
    const csv = buildPriceListCsvTemplate([{ ...row, list_price: null, min_quantity: 2 }], ",")
    expect(csv.split("\r\n")[1]).toEqual("PL-A,variant_1,Çay,Default,try,120,,2,")
  })

  it("guards cells that a spreadsheet would run as a formula, and quotes delimiters and quotes", () => {
    const csv = buildPriceListCsvTemplate(
      [
        { ...row, sku: "=HYPERLINK(1)", product: '+1;"x"', variant: "@a", variant_id: "-1" },
        { ...row, sku: "\tTAB", product: "\rCR", variant: "a\nb" },
      ],
      ";"
    )
    const [, first, second] = csv.split("\r\n")
    expect(first).toEqual(`'=HYPERLINK(1);'-1;"'+1;""x""";'@a;try;120;99,9;;`)
    expect(second).toEqual(`'\tTAB;variant_1;"'\rCR";"a\nb";try;120;99,9;;`)
  })

  it("reads back through the parser unchanged", () => {
    const csv = buildPriceListCsvTemplate(
      [{ ...row, sku: "=SUM(A1)", product: 'Çay; "özel"\nyeni' }],
      ";"
    )
    expect(parsePriceListCsv(utf8(csv))).toEqual({
      ok: true,
      skipped: 0,
      rows: [
        {
          row: 2,
          sku: "=SUM(A1)",
          variant_id: "variant_1",
          currency_code: "try",
          amount: 99.9,
          min_quantity: null,
          max_quantity: null,
        },
      ],
    })
  })
})

describe("csvDelimiterForLocale", () => {
  it("uses a semicolon where the decimal mark is a comma", () => {
    expect(csvDelimiterForLocale("tr")).toEqual(";")
    expect(csvDelimiterForLocale("de")).toEqual(";")
    expect(csvDelimiterForLocale("en")).toEqual(",")
    expect(csvDelimiterForLocale("ja")).toEqual(",")
  })
})
