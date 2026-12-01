import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { MercurModules, ProductAttributeValueDTO } from "@mercurjs/types"

import type ProductAttributeModuleService from "../../../modules/product-attribute/service"
import { compareRankedNames } from "../../../utils/option-value-order"

export const orderProductAttributeValuesStepId =
  "pa-order-product-attribute-values"

export type OrderProductAttributeValuesStepInput = {
  /** Per attribute, its value names in the wanted order. */
  orders: { attribute_id: string; names: string[] }[]
}

type ValueRank = Pick<ProductAttributeValueDTO, "id" | "rank">

/** Values the order does not name keep their place after the named ones. */
export const orderProductAttributeValuesStep = createStep(
  orderProductAttributeValuesStepId,
  async (input: OrderProductAttributeValuesStepInput, { container }) => {
    if (!input.orders.length) {
      return new StepResponse(void 0, [])
    }
    const service = container.resolve<ProductAttributeModuleService>(
      MercurModules.PRODUCT_ATTRIBUTE
    )
    const values = await service.listProductAttributeValues({
      attribute_id: input.orders.map((order) => order.attribute_id),
    })

    const updates = input.orders.flatMap(({ attribute_id, names }) => {
      const positions = new Map(names.map((name, index) => [name, index]))
      return values
        .filter((value) => value.attribute_id === attribute_id)
        .sort((a, b) => {
          const positionA = positions.get(a.name) ?? names.length
          const positionB = positions.get(b.name) ?? names.length
          return positionA - positionB || compareRankedNames(a, b)
        })
        .flatMap((value, rank) =>
          value.rank === rank ? [] : [{ id: value.id, rank }]
        )
    })

    const changedIds = new Set(updates.map((update) => update.id))
    const previous: ValueRank[] = values
      .filter((value) => changedIds.has(value.id))
      .map(({ id, rank }) => ({ id, rank }))

    if (updates.length) {
      await service.updateProductAttributeValues(updates)
    }
    return new StepResponse(void 0, previous)
  },
  async (previous: ValueRank[] | undefined, { container }) => {
    if (!previous?.length) {
      return
    }
    await container
      .resolve<ProductAttributeModuleService>(MercurModules.PRODUCT_ATTRIBUTE)
      .updateProductAttributeValues(previous)
  }
)
