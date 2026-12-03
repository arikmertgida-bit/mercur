import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { excludeUnapprovedRequests } from "../../../utils/request-visibility"
import { VendorGetProductTypesParamsType } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    Partial<VendorGetProductTypesParamsType>,
    VendorGetProductTypesParamsType
  >,
  res: MedusaResponse<HttpTypes.VendorProductTypeListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: product_types, metadata } = await query.graph({
    entity: "product_type",
    fields: req.queryConfig.fields,
    filters: await excludeUnapprovedRequests(
      req.scope,
      "product_type",
      req.filterableFields
    ),
    pagination: req.queryConfig.pagination,
  })

  res.json({
    product_types,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
