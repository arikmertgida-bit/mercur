import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { excludeUnapprovedRequests } from "../../../utils/request-visibility"
import { VendorGetProductTagsParamsInput, VendorGetProductTagsParamsType } from "./validators"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    VendorGetProductTagsParamsInput,
    VendorGetProductTagsParamsType
  >,
  res: MedusaResponse<HttpTypes.VendorProductTagListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: product_tags, metadata } = await query.graph({
    entity: "product_tag",
    fields: req.queryConfig.fields,
    filters: await excludeUnapprovedRequests(
      req.scope,
      "product_tag",
      req.filterableFields
    ),
    pagination: req.queryConfig.pagination,
  })

  res.json({
    product_tags,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
