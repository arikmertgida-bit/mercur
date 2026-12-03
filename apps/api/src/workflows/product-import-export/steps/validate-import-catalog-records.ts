import { AdminCreateProduct } from "@medusajs/framework/types"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { validateVisibleRequestRecords } from "@mercurjs/core/utils/request-visibility"

type ValidateImportCatalogRecordsStepInput = {
  products: AdminCreateProduct[]
}

const presentIds = (values: ReadonlyArray<string | null | undefined>): string[] =>
  values.filter((value): value is string => !!value)

/**
 * The CSV names tags, types, categories and collections, and Medusa resolves
 * tag values against every tag. A record a seller requested stays unusable
 * until an admin accepts it, through the import as through the product form.
 */
export const validateImportCatalogRecordsStep = createStep(
  "validate-import-catalog-records",
  async (input: ValidateImportCatalogRecordsStepInput, { container }) => {
    const { products } = input

    await validateVisibleRequestRecords(
      container,
      "product_tag",
      presentIds(products.flatMap((product) => (product.tags ?? []).map((tag) => tag.id)))
    )
    await validateVisibleRequestRecords(
      container,
      "product_type",
      presentIds(products.map((product) => product.type_id))
    )
    await validateVisibleRequestRecords(
      container,
      "product_category",
      presentIds(
        products.flatMap((product) => (product.categories ?? []).map((category) => category.id))
      )
    )
    await validateVisibleRequestRecords(
      container,
      "product_collection",
      presentIds(products.map((product) => product.collection_id))
    )

    return new StepResponse(undefined)
  }
)
