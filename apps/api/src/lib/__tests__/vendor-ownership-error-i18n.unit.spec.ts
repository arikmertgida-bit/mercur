import { MedusaError } from "@medusajs/framework/utils"
import {
  MEMBER_INVITE_EMAIL_MISMATCH_CODE,
  PRODUCT_SHIPPING_PROFILE_REQUIRED_CODE,
  PRODUCT_VARIANT_OPTIONS_REQUIRED_CODE,
  PROMOTION_PRODUCT_NOT_OWNED_CODE,
  SELLER_IMAGE_NOT_OWNED_CODE,
} from "@mercurjs/core/api/utils/vendor-error-codes"

import { SUPPORTED_VENDOR_LANGUAGES } from "../vendor-error-i18n/languages"
import { translateVendorError } from "../vendor-error-i18n/translate-error"

const errorWith = (code: string, type: string): MedusaError =>
  new MedusaError(type, "English source message", code)

describe("vendor ownership errors", () => {
  it.each([
    [SELLER_IMAGE_NOT_OWNED_CODE, MedusaError.Types.INVALID_DATA],
    [MEMBER_INVITE_EMAIL_MISMATCH_CODE, MedusaError.Types.NOT_ALLOWED],
    [PROMOTION_PRODUCT_NOT_OWNED_CODE, MedusaError.Types.INVALID_DATA],
    [PRODUCT_SHIPPING_PROFILE_REQUIRED_CODE, MedusaError.Types.INVALID_DATA],
    [PRODUCT_VARIANT_OPTIONS_REQUIRED_CODE, MedusaError.Types.INVALID_DATA],
  ])("translates %s in every panel language", (code, type) => {
    const messages = new Set<string>()
    for (const language of SUPPORTED_VENDOR_LANGUAGES) {
      const translated = translateVendorError(errorWith(code, type), language)
      expect(translated.code).toBe(code)
      expect(translated.message).not.toBe("English source message")
      expect(translated.message.length).toBeGreaterThan(10)
      messages.add(translated.message)
    }
    expect(messages.size).toBe(SUPPORTED_VENDOR_LANGUAGES.length)
  })

  it("answers another store's record like a missing one, in every panel language", () => {
    // requireSellerOwned rethrows the route helpers' NOT_FOUND errors, whose
    // English message names the entity and id.
    const foreign = new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Variant with id variant_123 was not found"
    )
    const messages = new Set<string>()
    for (const language of SUPPORTED_VENDOR_LANGUAGES) {
      const translated = translateVendorError(foreign, language)
      expect(translated.type).toBe(MedusaError.Types.NOT_FOUND)
      expect(translated.message).not.toContain("variant_123")
      messages.add(translated.message)
    }
    expect(messages.size).toBe(SUPPORTED_VENDOR_LANGUAGES.length)
    expect(translateVendorError(foreign, "tr").message).toBe("İstenen kayıt bulunamadı.")
  })

  it("uses the Turkish wording", () => {
    expect(
      translateVendorError(
        errorWith(SELLER_IMAGE_NOT_OWNED_CODE, MedusaError.Types.INVALID_DATA),
        "tr"
      ).message
    ).toBe("Görseller mağazanızın yüklediği dosyalardan olmalıdır.")
  })
})
