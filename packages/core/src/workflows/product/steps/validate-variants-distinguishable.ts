import { Query } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { z } from "zod"

import { PRODUCT_VARIANT_OPTIONS_REQUIRED_CODE } from "../../../api/utils/vendor-error-codes"
import { parseGraphRows } from "../../../utils/graph-rows"

const VariantProductRowSchema = z.object({
  id: z.string(),
  product_id: z.string().nullable(),
})

export type ValidateVariantsDistinguishableStepInput = {
  products: {
    product_id?: string
    added: { options?: Record<string, string> | null }[]
    removed_variant_ids?: string[]
  }[]
}

export const validateVariantsDistinguishableStepId =
  "validate-variants-distinguishable"

/**
 * A product without a variant axis is sold in a single version. A further
 * variant without option values could never be chosen by a customer, so it is
 * refused instead of being stored unreachable.
 */
export const validateVariantsDistinguishableStep = createStep(
  validateVariantsDistinguishableStepId,
  async (
    { products }: ValidateVariantsDistinguishableStepInput,
    { container }
  ) => {
    const candidates = products.filter(({ added }) =>
      added.some((variant) => !Object.keys(variant.options ?? {}).length)
    )
    if (!candidates.length) {
      return new StepResponse(void 0)
    }

    const productIds = candidates.flatMap(({ product_id }) =>
      product_id ? [product_id] : []
    )
    const existing = productIds.length
      ? parseGraphRows(
          VariantProductRowSchema,
          (
            await container
              .resolve<Query>(ContainerRegistrationKeys.QUERY)
              .graph({
                entity: "product_variant",
                fields: ["id", "product_id"],
                filters: { product_id: productIds },
              })
          ).data
        )
      : []

    for (const { product_id, added, removed_variant_ids } of candidates) {
      const kept = existing.filter(
        (variant) =>
          variant.product_id === product_id &&
          !removed_variant_ids?.includes(variant.id)
      )
      if (kept.length + added.length > 1) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "A variant needs option values when the product has other variants",
          PRODUCT_VARIANT_OPTIONS_REQUIRED_CODE
        )
      }
    }

    return new StepResponse(void 0)
  }
)
