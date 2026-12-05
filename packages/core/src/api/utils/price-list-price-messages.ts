/**
 * The English messages of the price-list price rule (price-list-prices.ts).
 * Kept free of imports so the apps/api error layers can match them by the
 * same text the rule throws.
 */
export const PRICE_AMOUNT_INVALID_MESSAGE =
  "Amount must be greater than 0 with at most 2 decimals"
export const PRICE_QUANTITY_INVALID_MESSAGE =
  "Quantity must be a whole number of at least 1"
export const PRICE_QUANTITY_RANGE_MESSAGE =
  "min_quantity cannot be greater than max_quantity"

export const PRICE_CURRENCY_NOT_SUPPORTED_CODE = "price_currency_not_supported"

const CURRENCY_MESSAGE_START = "Currency "
const CURRENCY_MESSAGE_END = " is not supported by the store"

export const priceCurrencyNotSupportedMessage = (currencyCode: string): string =>
  `${CURRENCY_MESSAGE_START}${currencyCode}${CURRENCY_MESSAGE_END}`

/** The currency code named in a priceCurrencyNotSupportedMessage, or null. */
export const currencyCodeOfNotSupportedMessage = (
  message: string
): string | null => {
  if (
    !message.startsWith(CURRENCY_MESSAGE_START) ||
    !message.endsWith(CURRENCY_MESSAGE_END)
  ) {
    return null
  }
  const code = message.slice(
    CURRENCY_MESSAGE_START.length,
    message.length - CURRENCY_MESSAGE_END.length
  )
  return code.length > 0 ? code : null
}
