import {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  excludeIds,
  getUnapprovedRequestIds,
  pruneCategoryChildren,
} from "../../../utils/request-visibility"

export const GET = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const hiddenIds = await getUnapprovedRequestIds(req.scope, "product_category")

  const { data: product_categories, metadata } = await query.graph({
    entity: "product_category",
    fields: req.queryConfig.fields,
    filters: excludeIds(req.filterableFields, hiddenIds),
    pagination: req.queryConfig.pagination,
  })

  const hidden = new Set(hiddenIds)
  for (const category of product_categories) {
    pruneCategoryChildren(category, hidden, { publicOnly: true })
  }

  res.json({
    product_categories,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
