import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  remoteQueryObjectFromString,
} from "@medusajs/framework/utils"
import { HttpTypes } from "@medusajs/framework/types"

import { AdminGetReservationsParamsInput } from "./validators"

// Only GET is overridden, to type the marketplace list filters (sku,
// seller_id) that ./middlewares.ts resolves. Medusa resolves duplicate routes
// per method, so the stock POST keeps working on its own — but the generated
// route manifest maps a path to a single module, so it is re-exported here for
// the typed client to keep seeing it.
export { POST } from "@medusajs/medusa/api/admin/reservations/route"

export const GET = async (
  req: AuthenticatedMedusaRequest<AdminGetReservationsParamsInput>,
  res: MedusaResponse<HttpTypes.AdminReservationListResponse>
): Promise<void> => {
  const remoteQuery = req.scope.resolve(ContainerRegistrationKeys.REMOTE_QUERY)

  const queryObject = remoteQueryObjectFromString({
    entryPoint: "reservation",
    variables: {
      filters: req.filterableFields,
      ...req.queryConfig.pagination,
    },
    fields: req.queryConfig.fields,
  })

  const { rows: reservations, metadata } = await remoteQuery(queryObject)

  res.json({
    reservations,
    count: metadata.count,
    offset: metadata.skip,
    limit: metadata.take,
  })
}
