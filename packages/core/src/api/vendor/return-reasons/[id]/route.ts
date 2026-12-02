import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { validateVisibleReturnReasons } from "../../../../utils/return-reason-visibility"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<HttpTypes.VendorReturnReasonResponse>
) => {
  await validateVisibleReturnReasons(req.scope, [req.params.id])

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [return_reason],
  } = await query.graph({
    entity: "return_reason",
    fields: req.queryConfig.fields,
    filters: {
      id: req.params.id,
    },
  })

  res.json({ return_reason })
}
