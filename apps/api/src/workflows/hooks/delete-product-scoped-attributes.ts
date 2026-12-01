import { deleteProductsWorkflow } from "@medusajs/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import type { ProductAttributeModuleService } from "@mercurjs/core/modules/product-attribute"
import { MercurModules } from "@mercurjs/types"

// An attribute a seller made for one product belongs to it. The attribute
// module does not know that the product was deleted, so the attribute and its
// values used to stay behind for good.
deleteProductsWorkflow.hooks.productsDeleted(
  async ({ ids }, { container }) => {
    const service = container.resolve<ProductAttributeModuleService>(
      MercurModules.PRODUCT_ATTRIBUTE
    )
    const scoped = ids.length
      ? await service.listProductAttributes(
          { product_id: ids },
          { select: ["id"] }
        )
      : []
    const attributeIds = scoped.map((attribute) => attribute.id)
    if (attributeIds.length) {
      await service.softDeleteProductAttributes(attributeIds)
    }
    return new StepResponse(attributeIds, attributeIds)
  },
  async (attributeIds: string[] | undefined, { container }) => {
    if (!attributeIds?.length) {
      return
    }
    await container
      .resolve<ProductAttributeModuleService>(MercurModules.PRODUCT_ATTRIBUTE)
      .restoreProductAttributes(attributeIds)
  }
)
