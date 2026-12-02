import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { linkCustomersToCustomerGroupWorkflow } from "@medusajs/core-flows"
import { HttpTypes } from "@mercurjs/types"

import { refetchCustomerGroup } from "../../helpers"
import { VendorManageCustomerGroupCustomersType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorManageCustomerGroupCustomersType>,
  res: MedusaResponse<HttpTypes.VendorCustomerGroupResponse>
) => {
  const { id } = req.params
  const add = req.validatedBody.add ?? []
  const remove = req.validatedBody.remove ?? []

  await linkCustomersToCustomerGroupWorkflow(req.scope).run({
    input: { id, add, remove },
  })

  const customer_group = await refetchCustomerGroup(
    id,
    req.scope,
    req.queryConfig.fields
  )

  res.json({ customer_group })
}
