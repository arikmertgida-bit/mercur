import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { z } from "zod"

import { parseGraphRows } from "../../../utils/graph-rows"
import { getSellerVisibleProductIds } from "../products/helpers"

const AttributeScopeRowSchema = z.object({
  id: z.string(),
  product_id: z.string().nullish(),
})

const ValueScopeRowSchema = z.object({
  id: z.string(),
  attribute: AttributeScopeRowSchema.nullish(),
})

/**
 * An attribute is either global (the platform catalog, `product_id` null) or
 * inline: created from one product's form and owned by that product alone.
 * A product may use the global ones and its own inline ones; on a product
 * that does not exist yet (`productId` undefined) only global ones.
 */
const usableOn = (
  productId: string | undefined,
  attribute: z.infer<typeof AttributeScopeRowSchema> | null | undefined
): boolean =>
  !!attribute && (!attribute.product_id || attribute.product_id === productId)

const throwNotFound = (label: string, id: string): never => {
  throw new MedusaError(
    MedusaError.Types.NOT_FOUND,
    `${label} with id ${id} was not found`
  )
}

export const validateProductAttributesFor = async (
  scope: MedusaContainer,
  productId: string | undefined,
  attributeIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(attributeIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_attribute",
    fields: ["id", "product_id"],
    filters: { id: ids },
  })

  const usable = new Set(
    parseGraphRows(AttributeScopeRowSchema, data)
      .filter((attribute) => usableOn(productId, attribute))
      .map((attribute) => attribute.id)
  )
  const missing = ids.find((id) => !usable.has(id))

  if (missing) {
    throwNotFound("Product attribute", missing)
  }
}

/** Attribute value ids must be values of an attribute the product may use. */
export const validateProductAttributeValuesFor = async (
  scope: MedusaContainer,
  productId: string | undefined,
  valueIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(valueIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_attribute_value",
    fields: ["id", "attribute.id", "attribute.product_id"],
    filters: { id: ids },
  })

  const usable = new Set(
    parseGraphRows(ValueScopeRowSchema, data)
      .filter((value) => usableOn(productId, value.attribute))
      .map((value) => value.id)
  )
  const missing = ids.find((id) => !usable.has(id))

  if (missing) {
    throwNotFound("Product attribute value", missing)
  }
}

/**
 * A seller reads the global attributes and the inline attributes of its own
 * products; another store's inline attribute answers 404.
 */
export const validateSellerVisibleProductAttribute = async (
  scope: MedusaContainer,
  sellerId: string,
  attributeId: string
): Promise<void> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_attribute",
    fields: ["id", "product_id"],
    filters: { id: attributeId },
  })

  const [attribute] = parseGraphRows(AttributeScopeRowSchema, data)
  if (!attribute) {
    return throwNotFound("Product attribute", attributeId)
  }
  if (!attribute.product_id) {
    return
  }

  const ownProductIds = await getSellerVisibleProductIds(scope, sellerId)
  if (!ownProductIds.includes(attribute.product_id)) {
    throwNotFound("Product attribute", attributeId)
  }
}
