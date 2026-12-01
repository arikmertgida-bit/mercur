import {
  createWorkflow,
  transform,
  when,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  AdditionalData,
  CreateProductVariantDTO,
} from "@medusajs/framework/types"
import {
  createInventoryLevelsWorkflow,
  createProductVariantsWorkflow,
  useQueryGraphStep,
} from "@medusajs/medusa/core-flows"
import { z } from "zod"

import { associateSellersWithInventoryItemStep } from "../../inventory-item/steps"
import { parseGraphRows } from "../../../utils/graph-rows"
import { validateVariantsDistinguishableStep } from "../steps"
import { withNextVariantRanks } from "../utils/next-variant-ranks"
import { withoutEmptyOptions } from "../utils/variant-options"

const VariantInventoryRowSchema = z.object({
  id: z.string(),
  inventory_items: z
    .array(z.object({ inventory_item_id: z.string() }).nullable())
    .nullish(),
})

const VariantRankRowSchema = z.object({
  product_id: z.string().nullable(),
  variant_rank: z.number().nullable(),
})

export type SellerProductVariantInput = {
  variant: Omit<CreateProductVariantDTO, "manage_inventory"> & {
    prices?: { amount: number; currency_code: string }[]
  }
  inventory: { location_id: string; quantity: number }[]
}

export type CreateSellerProductVariantWorkflowInput = {
  seller_id: string
  variants: SellerProductVariantInput[]
} & AdditionalData

export const createSellerProductVariantWorkflowId =
  "mercur-create-seller-product-variant"

/**
 * Adds variants to a seller's product from the admin side. Like a variant the
 * seller adds itself each one is always stock-tracked, its stock goes to the
 * seller's own locations and its inventory item belongs to the seller (the
 * vendor inventory view is scoped by that link).
 */
export const createSellerProductVariantWorkflow = createWorkflow(
  createSellerProductVariantWorkflowId,
  (
    input: WorkflowData<CreateSellerProductVariantWorkflowInput>
  ): WorkflowResponse<{ ids: string[] }> => {
    validateVariantsDistinguishableStep(
      transform({ input }, ({ input }) => ({
        products: Array.from(
          new Set(
            input.variants.flatMap(({ variant }) =>
              variant.product_id ? [variant.product_id] : []
            )
          )
        ).map((product_id) => ({
          product_id,
          added: input.variants.flatMap(({ variant }) =>
            variant.product_id === product_id
              ? [{ options: variant.options }]
              : []
          ),
        })),
      }))
    )

    const { data: existingVariants } = useQueryGraphStep({
      entity: "product_variant",
      fields: ["product_id", "variant_rank"],
      filters: transform({ input }, ({ input }) => ({
        product_id: input.variants.flatMap(({ variant }) =>
          variant.product_id ? [variant.product_id] : []
        ),
      })),
    }).config({ name: "mercur-seller-variant-existing-ranks" })

    const created = createProductVariantsWorkflow.runAsStep({
      input: transform({ input, existingVariants }, ({ input, existingVariants }) => ({
        product_variants: withNextVariantRanks(
          input.variants.map(({ variant }) => ({
            ...withoutEmptyOptions(variant),
            manage_inventory: true,
          })),
          parseGraphRows(VariantRankRowSchema, existingVariants)
        ),
        additional_data: input.additional_data,
      })),
    })

    const variantIds = transform({ created }, ({ created }) =>
      created.map((variant) => variant.id)
    )

    const { data: variantRows } = useQueryGraphStep({
      entity: "product_variant",
      fields: ["id", "inventory_items.inventory_item_id"],
      filters: transform({ variantIds }, ({ variantIds }) => ({
        id: variantIds,
      })),
    }).config({ name: "mercur-seller-variant-inventory-items" })

    const stock = transform(
      { input, variantIds, variantRows },
      ({ input, variantIds, variantRows }) => {
        const itemsByVariant = new Map(
          parseGraphRows(VariantInventoryRowSchema, variantRows).map((row) => [
            row.id,
            (row.inventory_items ?? []).flatMap((item) =>
              item ? [item.inventory_item_id] : []
            ),
          ])
        )
        const links: { inventory_item_id: string; seller_id: string }[] = []
        const levels: {
          inventory_item_id: string
          location_id: string
          stocked_quantity: number
        }[] = []
        variantIds.forEach((variantId, index) => {
          const itemIds = itemsByVariant.get(variantId) ?? []
          for (const inventory_item_id of itemIds) {
            links.push({ inventory_item_id, seller_id: input.seller_id })
          }
          const [inventoryItemId] = itemIds
          if (!inventoryItemId) {
            return
          }
          for (const entry of input.variants[index]?.inventory ?? []) {
            levels.push({
              inventory_item_id: inventoryItemId,
              location_id: entry.location_id,
              stocked_quantity: entry.quantity,
            })
          }
        })
        return { links, levels }
      }
    )

    when({ stock }, ({ stock }) => stock.levels.length > 0).then(() =>
      createInventoryLevelsWorkflow.runAsStep({
        input: transform({ stock }, ({ stock }) => ({
          inventory_levels: stock.levels,
        })),
      })
    )

    associateSellersWithInventoryItemStep({ links: stock.links })

    return new WorkflowResponse(
      transform({ variantIds }, ({ variantIds }) => ({ ids: variantIds }))
    )
  }
)
