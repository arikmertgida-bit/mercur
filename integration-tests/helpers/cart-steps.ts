import { forEachInSequence, STEP } from "@mercurjs/core/utils/sequential"

type CartStepBody = { variant_id: string; quantity: number } | { option_id: string }

export interface CartPostApi<TConfig> {
    post: (url: string, body: CartStepBody, config: TConfig) => Promise<{ status: number }>
}

// Each call rewrites the same cart (totals, shipping methods per seller), so
// the calls run one after another, in the given order.
export const addLineItems = <TConfig>(
    api: CartPostApi<TConfig>,
    cartId: string,
    variantIds: readonly string[],
    config: TConfig
): Promise<void> =>
    forEachInSequence(variantIds, async (variantId) => {
        await api.post(
            `/store/carts/${cartId}/line-items`,
            { variant_id: variantId, quantity: 1 },
            config
        )
        return STEP.continue
    })

export const addShippingMethods = <TConfig>(
    api: CartPostApi<TConfig>,
    cartId: string,
    optionIds: readonly string[],
    config: TConfig
): Promise<void> =>
    forEachInSequence(optionIds, async (optionId) => {
        await api.post(
            `/store/carts/${cartId}/shipping-methods`,
            { option_id: optionId },
            config
        )
        return STEP.continue
    })

// The first shipping option of every seller group in a
// `/store/shipping-options` response.
export const firstOptionIdPerSeller = (
    groups: Record<string, readonly { id: string }[]>
): string[] => Object.values(groups).flatMap((options) => options.slice(0, 1).map((option) => option.id))

export const allOptionIds = (
    groups: Record<string, readonly { id: string }[]>
): string[] => Object.values(groups).flatMap((options) => options.map((option) => option.id))
