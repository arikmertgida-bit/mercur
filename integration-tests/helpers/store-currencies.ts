import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/**
 * Vendor price-list prices are limited to the store's supported currencies.
 * The default test store supports only "eur"; specs pricing in other
 * currencies declare them here, the first one becoming the default.
 */
export const setStoreCurrencies = async (
  container: MedusaContainer,
  codes: string[]
): Promise<void> => {
  const storeModule = container.resolve(Modules.STORE)
  const [store] = await storeModule.listStores()
  await storeModule.updateStores(store.id, {
    supported_currencies: codes.map((currency_code, index) => ({
      currency_code,
      is_default: index === 0,
    })),
  })
}
