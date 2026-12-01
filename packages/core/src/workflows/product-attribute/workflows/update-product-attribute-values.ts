import { AdditionalData } from "@medusajs/framework/types"
import {
  createHook,
  createWorkflow,
  transform,
  WorkflowResponse,
  type Hook,
  type ReturnWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import {
  ProductAttributeValueDTO,
  UpdateProductAttributeValueDTO,
} from "@mercurjs/types"

import { ProductAttributeValueWorkflowEvents } from "../events"
import {
  syncProductOptionValuesStep,
  updateProductAttributeValuesStep,
} from "../steps"
import { QueryFilter } from "../../../utils/query-filter"

export type UpdateProductAttributeValuesWorkflowInput = {
  selector: QueryFilter
  update: UpdateProductAttributeValueDTO
} & AdditionalData

export type UpdateProductAttributeValuesWorkflowHooks = [
  Hook<
    "validate",
    { input: UpdateProductAttributeValuesWorkflowInput },
    void
  >,
  Hook<
    "productAttributeValuesUpdated",
    {
      values: ProductAttributeValueDTO[]
      additional_data: AdditionalData["additional_data"]
    },
    void
  >,
]

export const updateProductAttributeValuesWorkflowId =
  "update-product-attribute-values"

export const updateProductAttributeValuesWorkflow: ReturnWorkflow<
  UpdateProductAttributeValuesWorkflowInput,
  ProductAttributeValueDTO[],
  UpdateProductAttributeValuesWorkflowHooks
> = createWorkflow(
  updateProductAttributeValuesWorkflowId,
  function (input: UpdateProductAttributeValuesWorkflowInput) {
    const validate = createHook("validate", { input })

    const values = updateProductAttributeValuesStep({
      selector: input.selector,
      update: input.update,
    })

    syncProductOptionValuesStep(
      transform({ values }, ({ values }) => ({
        attribute_ids: values.flatMap((value) =>
          value.attribute_id ? [value.attribute_id] : [],
        ),
      })),
    )

    emitEventStep({
      eventName: ProductAttributeValueWorkflowEvents.UPDATED,
      data: transform({ values }, ({ values }) =>
        values.map((v) => ({ id: v.id })),
      ),
    })

    const productAttributeValuesUpdated = createHook(
      "productAttributeValuesUpdated",
      {
        values,
        additional_data: input.additional_data,
      },
    )

    return new WorkflowResponse(values, {
      hooks: [validate, productAttributeValuesUpdated],
    })
  },
)
