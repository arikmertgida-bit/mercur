import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"
import { VendorProductCategoryParamsType } from "../validators"
import {
  getUnapprovedRequestIds,
  pruneCategoryChildren,
} from "../../../../utils/request-visibility"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    Partial<VendorProductCategoryParamsType>,
    VendorProductCategoryParamsType
  >,
  res: MedusaResponse<HttpTypes.VendorProductCategoryResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const hidden = new Set(
    await getUnapprovedRequestIds(req.scope, "product_category")
  )

  if (hidden.has(req.params.id)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product category with id ${req.params.id} was not found`
    )
  }

  const {
    data: [product_category],
  } = await query.graph({
    entity: "product_category",
    fields: req.queryConfig.fields,
    filters: { id: req.params.id },
  })

  if (!product_category) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product category with id ${req.params.id} was not found`
    )
  }

  pruneCategoryChildren(product_category, hidden, { publicOnly: false })

  res.json({ product_category })
}
