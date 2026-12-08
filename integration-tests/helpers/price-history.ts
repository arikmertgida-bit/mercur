import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getIstanbulDateString } from "@acme/api/src/lib/reference-price"
import { REFERENCE_PRICE_WINDOW_DAYS, VARIANT_PRICE_HISTORY_MODULE } from "@acme/api/src/modules/variant-price-history"
import VariantPriceHistoryService from "@acme/api/src/modules/variant-price-history/service"

function shiftDay(date: string, days: number): string {
    const result = new Date(`${date}T00:00:00.000Z`)
    result.setUTCDate(result.getUTCDate() + days)
    return result.toISOString().slice(0, 10)
}

/**
 * Daily price snapshots for the ten Istanbul days before today (or the days
 * given), as the 00:00 job would have written them. A product discount is
 * refused without them (10-day reference price rule, 5g-2), so a suite that
 * puts a product on sale seeds them first.
 */
export async function seedPriceHistory(
    container: MedusaContainer,
    input: {
        variantIds: string[]
        currencyCode?: string
        sellerId?: string
        fromOffset?: number
        toOffset?: number
        amount?: number
    }
): Promise<void> {
    const service = container.resolve<VariantPriceHistoryService>(VARIANT_PRICE_HISTORY_MODULE)
    const today = getIstanbulDateString(new Date())
    const fromOffset = input.fromOffset ?? -REFERENCE_PRICE_WINDOW_DAYS
    const toOffset = input.toOffset ?? -1
    const rows = []
    for (const variantId of input.variantIds) {
        for (let offset = fromOffset; offset <= toOffset; offset++) {
            rows.push({
                variant_id: variantId,
                seller_id: input.sellerId ?? "seller_test",
                currency_code: input.currencyCode ?? "usd",
                amount: input.amount ?? 1000,
                captured_date: shiftDay(today, offset),
            })
        }
    }
    if (rows.length > 0) {
        await service.createVariantPriceSnapshots(rows)
    }
}

export async function seedProductPriceHistory(
    container: MedusaContainer,
    productIds: string[],
    currencyCode = "usd"
): Promise<void> {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
        entity: "product_variant",
        fields: ["id"],
        filters: { product_id: productIds },
    })
    await seedPriceHistory(container, {
        variantIds: data.map((variant: { id: string }) => variant.id),
        currencyCode,
    })
}
