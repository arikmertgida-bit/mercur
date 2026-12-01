import type { ExecArgs, IProductModuleService } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { ProductAttributeModuleService } from "@mercurjs/core/modules/product-attribute"
import { removeProductAttributesFromProductWorkflow } from "@mercurjs/core/workflows"
import { MercurModules } from "@mercurjs/types"
import { z } from "zod"

/**
 * Title → value of the only option the panels and the product workflow used to
 * give a product without a variant axis.
 */
const PLACEHOLDERS = new Map([
  ["__default__", "__default__"],
  ["Default Option", "Default"],
  ["Default option", "Default option value"],
  ["Varsayılan seçenek", "Varsayılan seçenek değeri"],
])

const ProductOptionsRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  options: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        values: z.array(z.object({ value: z.string() })),
      })
    )
    .nullish(),
})

/**
 * A product sold in a single version has no option any more; this takes the
 * placeholder option away from the products stored before. Customers read it
 * as "Varsayılan seçenek: Varsayılan seçenek değeri". Nothing else on the
 * product or its variants changes.
 */
export default async function removePlaceholderProductOptions({
  container,
}: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const productService = container.resolve<IProductModuleService>(
    Modules.PRODUCT
  )
  const attributeService = container.resolve<ProductAttributeModuleService>(
    MercurModules.PRODUCT_ATTRIBUTE
  )

  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "options.id",
      "options.title",
      "options.values.value",
    ],
  })

  const placeholders = z
    .array(ProductOptionsRowSchema)
    .parse(data)
    .flatMap((product) =>
      (product.options ?? [])
        .filter(
          ({ title, values }) =>
            values.length === 1 && PLACEHOLDERS.get(title) === values[0].value
        )
        .map((option) => ({
          product_id: product.id,
          title: product.title,
          option_id: option.id,
        }))
    )

  await placeholders.reduce<Promise<void>>(
    async (previous, { product_id, title, option_id }) => {
      await previous
      const attributes = await attributeService.listProductAttributes(
        { product_id, product_option_id: option_id },
        { select: ["id"] }
      )
      // Deleting the row also unlinks it from the product and its variants;
      // Medusa refuses to detach an option a variant still uses.
      await productService.deleteProductOptions([option_id])
      if (attributes.length) {
        await removeProductAttributesFromProductWorkflow(container).run({
          input: {
            product_id,
            remove: attributes.map((attribute) => attribute.id),
          },
        })
      }
      logger.info(`Placeholder option removed: ${title} (${product_id})`)
    },
    Promise.resolve()
  )

  logger.info(`Placeholder options removed: ${placeholders.length}`)
}
