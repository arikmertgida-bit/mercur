import {
  createWorkflow,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { parseProductCsvStep } from "@medusajs/core-flows"
import { createProductsWorkflow } from "@mercurjs/core/workflows"
import { validateProductsToImportStep } from "../steps/validate-products-to-import"
import { validateImportShippingProfilesStep } from "../steps/validate-import-shipping-profiles"
import { validateImportImagesStep } from "../steps/validate-import-images"
import { validateImportCatalogRecordsStep } from "../steps/validate-import-catalog-records"
import { normalizeImportText } from "../normalize-import-text"
import { resolveImportAttributesStep } from "../steps/resolve-import-attributes"

type ImportSellerProductsWorkflowInput = {
  file_content: string
  seller_id: string
}

export const importSellerProductsWorkflow = createWorkflow(
  "import-seller-products",
  function (input: ImportSellerProductsWorkflowInput) {
    const csvProducts = parseProductCsvStep(input.file_content)
    const parsedProducts = transform({ csvProducts }, ({ csvProducts }) =>
      normalizeImportText(csvProducts)
    )

    validateProductsToImportStep({ products: parsedProducts })
    validateImportShippingProfilesStep({
      products: parsedProducts,
      seller_id: input.seller_id,
    })
    validateImportImagesStep({
      products: parsedProducts,
      seller_id: input.seller_id,
    })
    validateImportCatalogRecordsStep({ products: parsedProducts })

    const importProducts = resolveImportAttributesStep({
      products: parsedProducts,
    })

    const productsInput = transform(
      { importProducts, input },
      ({ importProducts, input }) => ({
        products: importProducts.map((product) => ({
          ...product,
          status: product.status || "draft",
          seller_ids: [input.seller_id],
          // Seller variants are always stock-tracked, whatever the CSV says.
          variants: product.variants?.map((variant) => ({
            ...variant,
            manage_inventory: true,
          })),
        })),
        created_by: input.seller_id,
      })
    )

    const createdProducts = createProductsWorkflow.runAsStep({
      input: productsInput,
    })

    return new WorkflowResponse(createdProducts)
  }
)
