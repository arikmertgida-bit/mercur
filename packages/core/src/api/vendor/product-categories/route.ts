import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import {
  excludeIds,
  getUnapprovedRequestIds,
  pruneCategoryChildren,
} from "../../../utils/request-visibility"
import { VendorGetProductCategoriesParamsInput, VendorGetProductCategoriesParamsType } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    VendorGetProductCategoriesParamsInput,
    VendorGetProductCategoriesParamsType
  >,
  res: MedusaResponse<HttpTypes.VendorProductCategoryListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const filters = req.filterableFields
  const q = filters.q

  // Medusa's default `q` free-text search also matches the long marketing
  // `description` field (searchable() on the ProductCategory model), so a
  // generic word appearing anywhere in another category's description (e.g.
  // "saat" meaning "hour") surfaces unrelated categories. Category search is
  // a name lookup, so match on `name` only.
  if (typeof q === "string" && q.length > 0) {
    delete filters.q
    filters.name = { $ilike: `%${q}%` }
  }

  const hiddenIds = await getUnapprovedRequestIds(req.scope, "product_category")

  const { data: product_categories, metadata } = await query.graph({
    entity: "product_category",
    fields: req.queryConfig.fields,
    filters: excludeIds(filters, hiddenIds),
    pagination: req.queryConfig.pagination,
  })

  const hidden = new Set(hiddenIds)
  for (const category of product_categories) {
    pruneCategoryChildren(category, hidden, { publicOnly: false })
  }

  res.json({
    product_categories,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
