import { getOrderDetailWorkflow } from "@medusajs/core-flows"
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { HttpTypes } from "@mercurjs/types"

import { toHttpOrder } from "../../../../utils/http-order"
import {
  normalizeOrderPaymentCollections,
  withCartPaymentCollectionFields,
} from "../../../utils/split-order-payment-status"
import { AdminGetOrderParamsInput, AdminGetOrderParamsType } from "../validators"

// Only GET is overridden. Medusa resolves duplicate routes per method, so the
// stock POST would keep working on its own — but the generated route manifest
// maps a path to a single module, so it has to be re-exported here for the
// typed client to keep seeing it.
export { POST } from "@medusajs/medusa/api/admin/orders/[id]/route"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    AdminGetOrderParamsInput,
    AdminGetOrderParamsType
  >,
  res: MedusaResponse<HttpTypes.AdminOrderDetailResponse>
): Promise<void> => {
  const workflow = getOrderDetailWorkflow(req.scope)
  const { result } = await workflow.run({
    input: {
      fields: withCartPaymentCollectionFields(req.queryConfig.fields),
      order_id: req.params.id,
      version: req.validatedQuery.version,
    },
  })

  normalizeOrderPaymentCollections(result, req.queryConfig.fields)

  res.json({ order: toHttpOrder(result) })
}
