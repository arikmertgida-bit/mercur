import {
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

import {
  excludeIds,
  getUnapprovedRequestIds,
  pruneCategoryChildren,
} from "../../../../utils/request-visibility"

export const GET = async (
  req: MedusaRequest,
  res: MedusaResponse
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const hiddenIds = await getUnapprovedRequestIds(req.scope, "product_category")

  const {
    data: [product_category],
  } = await query.graph({
    entity: "product_category",
    fields: req.queryConfig.fields,
    filters: excludeIds({ ...req.filterableFields, id: req.params.id }, hiddenIds),
  })

  if (!product_category) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product category with id ${req.params.id} was not found`
    )
  }

  pruneCategoryChildren(product_category, new Set(hiddenIds), { publicOnly: true })

  res.json({ product_category })
}
