import { translateAdminError } from "../admin-error-i18n/translate-error"
import { SUPPORTED_ADMIN_LANGUAGES } from "../admin-error-i18n/languages"
import {
  DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE,
  DiscountReferenceHistoryError,
} from "../discount-reference/errors"
import { formatDiscountHistoryMessage } from "../discount-reference/messages"
import { SUPPORTED_VENDOR_LANGUAGES } from "../vendor-error-i18n/languages"
import { translateVendorError } from "../vendor-error-i18n/translate-error"

const GAP = {
  product_id: "prod_1",
  product_title: "Koşu Ayakkabısı",
  missing_days: 7,
  earliest_start_date: "2026-12-18",
}

describe("discount reference history error", () => {
  it("is a not-allowed error with its own code and an English message", () => {
    const error = new DiscountReferenceHistoryError([GAP])

    expect(error.type).toEqual("not_allowed")
    expect(error.code).toEqual(DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE)
    expect(error.message).toEqual(
      "This discount cannot be saved yet: a product needs a tracked price on each of the 10 days before its discount starts.\n" +
        "Koşu Ayakkabısı: missing days 7, earliest start December 18, 2026"
    )
  })

  it("names the product, the missing days and the date in Turkish", () => {
    expect(formatDiscountHistoryMessage([GAP], "tr").split("\n")[1]).toEqual(
      "Koşu Ayakkabısı: eksik gün 7, en erken başlangıç 18 Aralık 2026"
    )
  })

  it("fills every placeholder in every panel language", () => {
    for (const language of [...SUPPORTED_VENDOR_LANGUAGES, "en" as const]) {
      const message = formatDiscountHistoryMessage([GAP], language)
      expect(message).not.toMatch(/\{(product|days|date|count)\}/)
      expect(message).toContain("Koşu Ayakkabısı")
      expect(message).toContain("7")
      expect(message).toContain("2026")
    }
  })

  it("keeps a product title literal", () => {
    const message = formatDiscountHistoryMessage([{ ...GAP, product_title: "Kit $& {date}" }], "en")
    expect(message).toContain("Kit $& {date}: missing days 7")
  })

  it("lists ten products and counts the rest", () => {
    const gaps = Array.from({ length: 13 }, (_, index) => ({ ...GAP, product_id: `prod_${index}` }))
    const lines = formatDiscountHistoryMessage(gaps, "tr").split("\n")

    expect(lines).toHaveLength(12)
    expect(lines[11]).toEqual("Diğer ürünler: 3")
  })

  it("is worded by both panels' translators", () => {
    const error = new DiscountReferenceHistoryError([GAP])
    for (const language of SUPPORTED_VENDOR_LANGUAGES) {
      expect(translateVendorError(error, language)).toEqual({
        code: DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE,
        type: "not_allowed",
        message: formatDiscountHistoryMessage([GAP], language),
      })
    }
    for (const language of SUPPORTED_ADMIN_LANGUAGES) {
      expect(translateAdminError(error, language).message).toEqual(formatDiscountHistoryMessage([GAP], language))
    }
  })
})
