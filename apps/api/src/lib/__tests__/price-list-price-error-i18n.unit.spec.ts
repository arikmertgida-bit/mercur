import { MedusaError } from "@medusajs/framework/utils"
import {
  PRICE_AMOUNT_INVALID_MESSAGE,
  PRICE_CURRENCY_NOT_SUPPORTED_CODE,
  PRICE_QUANTITY_INVALID_MESSAGE,
  PRICE_QUANTITY_RANGE_MESSAGE,
  priceCurrencyNotSupportedMessage,
} from "@mercurjs/core/api/utils/price-list-price-messages"

import { SUPPORTED_ADMIN_LANGUAGES } from "../admin-error-i18n/languages"
import { translateAdminError } from "../admin-error-i18n/translate-error"
import { SUPPORTED_VENDOR_LANGUAGES } from "../vendor-error-i18n/languages"
import { translateVendorError } from "../vendor-error-i18n/translate-error"

const AMOUNT = PRICE_AMOUNT_INVALID_MESSAGE
const QUANTITY = PRICE_QUANTITY_INVALID_MESSAGE
const RANGE = PRICE_QUANTITY_RANGE_MESSAGE

const validation = (...segments: string[]): MedusaError =>
  new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Invalid request: ${segments.join("; ")}`
  )

const currency = (code: string): MedusaError =>
  new MedusaError(
    MedusaError.Types.INVALID_DATA,
    priceCurrencyNotSupportedMessage(code),
    PRICE_CURRENCY_NOT_SUPPORTED_CODE
  )

describe("price-list price rule errors", () => {
  it("uses the Turkish wording on both panels", () => {
    const expected: [MedusaError, string][] = [
      [validation(AMOUNT), "Tutar 0'dan büyük olmalı ve en fazla 2 ondalık basamak içermelidir."],
      [validation(QUANTITY), "Adet en az 1 olan bir tam sayı olmalıdır."],
      [validation(RANGE), "En az adet, en çok adetten büyük olamaz."],
      [currency("usd"), "USD para birimi mağazada desteklenmiyor."],
    ]
    for (const [error, message] of expected) {
      expect(translateAdminError(error, "tr").message).toBe(message)
      expect(translateVendorError(error, "tr").message).toBe(message)
    }
  })

  it("keeps the currency code in a right-to-left language", () => {
    for (const translate of [translateAdminError, translateVendorError]) {
      const message = translate(currency("usd"), "ar").message
      expect(message).toContain("USD")
      expect(message).not.toBe(translate(validation("x"), "ar").message)
    }
  })

  it("joins the issues of one request", () => {
    expect(translateVendorError(validation(AMOUNT, RANGE), "tr").message).toBe(
      "Tutar 0'dan büyük olmalı ve en fazla 2 ondalık basamak içermelidir. En az adet, en çok adetten büyük olamaz."
    )
  })

  it.each([
    ["amount", validation(AMOUNT)],
    ["quantity", validation(QUANTITY)],
    ["range", validation(RANGE)],
    ["currency", currency("usd")],
  ])("translates the %s rule in every panel language", (_name, error) => {
    const fallback = (message: string): boolean =>
      message === translateAdminError(validation("x"), "tr").message
    const admin = new Set<string>()
    for (const language of SUPPORTED_ADMIN_LANGUAGES) {
      const { message } = translateAdminError(error, language)
      expect(message).not.toBe(translateAdminError(validation("x"), language).message)
      expect(message).not.toContain("{")
      admin.add(message)
    }
    const vendor = new Set<string>()
    for (const language of SUPPORTED_VENDOR_LANGUAGES) {
      const { message } = translateVendorError(error, language)
      expect(message).not.toBe(translateVendorError(validation("x"), language).message)
      expect(message).toBe(translateAdminError(error, language).message)
      vendor.add(message)
    }
    expect(fallback(translateAdminError(error, "tr").message)).toBe(false)
    expect(admin.size).toBe(SUPPORTED_ADMIN_LANGUAGES.length)
    expect(vendor.size).toBe(SUPPORTED_VENDOR_LANGUAGES.length)
  })

  it("keeps the code of the currency error", () => {
    expect(translateAdminError(currency("eur"), "tr").code).toBe(
      PRICE_CURRENCY_NOT_SUPPORTED_CODE
    )
    expect(translateVendorError(currency("eur"), "de").message).toContain("EUR")
  })
})
