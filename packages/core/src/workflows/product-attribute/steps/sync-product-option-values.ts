import {
  IProductModuleService,
  ProductOptionValueDTO,
  UpdateProductOptionValueDTO,
} from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MercurModules } from "@mercurjs/types"

import type ProductAttributeModuleService from "../../../modules/product-attribute/service"

export const syncProductOptionValuesStepId = "pa-sync-product-option-values"

export type SyncProductOptionValuesStepInput = {
  attribute_ids: string[]
}

// Medusa stores `rank` on the value but its update DTO does not declare it.
type OptionValueUpdate = UpdateProductOptionValueDTO & { rank?: number | null }

type OptionValueRow = Pick<ProductOptionValueDTO, "id" | "value"> & {
  rank?: number | null
}

const applyUpdates = (
  service: IProductModuleService,
  rows: OptionValueRow[]
): Promise<void> =>
  rows.reduce<Promise<void>>(async (previous, row) => {
    await previous
    const update: OptionValueUpdate = { value: row.value, rank: row.rank }
    await service.updateProductOptionValues(row.id, update)
  }, Promise.resolve())

/**
 * Writes the name and the rank of every variant-axis attribute value onto the
 * Medusa option value that mirrors it. The attribute values are the source:
 * their rank is the order the seller (product-scoped) or the admin (catalog)
 * entered, and the option value is what variants and the storefront read.
 */
export const syncProductOptionValuesStep = createStep(
  syncProductOptionValuesStepId,
  async (input: SyncProductOptionValuesStepInput, { container }) => {
    const attributeIds = Array.from(new Set(input.attribute_ids))
    if (!attributeIds.length) {
      return new StepResponse(void 0, [])
    }

    const attributeService = container.resolve<ProductAttributeModuleService>(
      MercurModules.PRODUCT_ATTRIBUTE
    )
    const productService = container.resolve<IProductModuleService>(
      Modules.PRODUCT
    )

    const values = await attributeService.listProductAttributeValues({
      attribute_id: attributeIds,
    })
    const wantedById = new Map(
      values.flatMap((value) =>
        value.product_option_value_id
          ? [[value.product_option_value_id, value] as const]
          : []
      )
    )
    if (!wantedById.size) {
      return new StepResponse(void 0, [])
    }

    const current: OptionValueRow[] =
      await productService.listProductOptionValues({
        id: Array.from(wantedById.keys()),
      })

    const changed = current.filter((row) => {
      const wanted = wantedById.get(row.id)
      return wanted && (wanted.name !== row.value || wanted.rank !== row.rank)
    })
    const previous = changed.map((row) => ({
      id: row.id,
      value: row.value,
      rank: row.rank ?? null,
    }))

    await applyUpdates(
      productService,
      changed.flatMap((row) => {
        const wanted = wantedById.get(row.id)
        return wanted
          ? [{ id: row.id, value: wanted.name, rank: wanted.rank }]
          : []
      })
    )

    return new StepResponse(void 0, previous)
  },
  async (previous: OptionValueRow[] | undefined, { container }) => {
    if (!previous?.length) {
      return
    }
    await applyUpdates(
      container.resolve<IProductModuleService>(Modules.PRODUCT),
      previous
    )
  }
)
