import type { Query } from "@medusajs/framework"
import { AdminCreateProduct } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { AttributeType, type ProductAttributeBatchAdd } from "@mercurjs/types"
import { z } from "zod"

/** The placeholder option of a product without a real axis (see `createProductsWorkflow`). */
const PLACEHOLDER_OPTION = "__default__"

const CatalogAxisRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  values: z.array(z.object({ id: z.string(), name: z.string() })).nullish(),
})

type CatalogAxis = z.infer<typeof CatalogAxisRowSchema>

type ImportOption = { title: string; values?: string[] }

const toAttribute = (
  option: ImportOption,
  axes: Map<string, CatalogAxis>
): ProductAttributeBatchAdd => {
  const values = option.values ?? []
  const axis = axes.get(option.title)
  const idByName = new Map(
    (axis?.values ?? []).map((value) => [value.name, value.id])
  )
  const valueIds = values.flatMap((value) => {
    const id = idByName.get(value)
    return id ? [id] : []
  })

  return axis && valueIds.length === values.length
    ? { id: axis.id, value_ids: valueIds }
    : {
        title: option.title,
        type: AttributeType.MULTI_SELECT,
        values,
        is_variant_axis: true,
      }
}

export type ResolveImportAttributesStepInput = {
  products: AdminCreateProduct[]
}

/**
 * Seller products get their variant axes from attributes, while a CSV names
 * plain options. An option of the same name as a catalog axis that knows all
 * its values uses that axis; any other one becomes the product's own axis, in
 * row order.
 */
export const resolveImportAttributesStep = createStep(
  "resolve-import-attributes",
  async (input: ResolveImportAttributesStepInput, { container }) => {
    const optionsByProduct = input.products.map((product) =>
      (product.options ?? []).flatMap((option): ImportOption[] =>
        "title" in option && option.title !== PLACEHOLDER_OPTION ? [option] : []
      )
    )
    const titles = Array.from(
      new Set(optionsByProduct.flat().map((option) => option.title))
    )

    const axes = new Map<string, CatalogAxis>()
    if (titles.length) {
      const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "product_attribute",
        fields: ["id", "name", "values.id", "values.name"],
        filters: {
          name: titles,
          type: AttributeType.MULTI_SELECT,
          is_variant_axis: true,
          is_active: true,
          product_id: null,
        },
      })
      for (const axis of z.array(CatalogAxisRowSchema).parse(data)) {
        axes.set(axis.name, axis)
      }
    }

    return new StepResponse(
      input.products.map((product, index) => ({
        ...product,
        attributes: optionsByProduct[index].map((option) =>
          toAttribute(option, axes)
        ),
        variants: product.variants?.map((variant) => ({
          ...variant,
          options: Object.fromEntries(
            Object.entries(variant.options ?? {}).filter(
              ([title]) => title !== PLACEHOLDER_OPTION
            )
          ),
        })),
      }))
    )
  }
)
