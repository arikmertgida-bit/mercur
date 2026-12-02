import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { linkCustomerGroupsToCustomerWorkflow } from "@medusajs/core-flows"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"

import { VendorManageCustomerCustomerGroupsType } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorManageCustomerCustomerGroupsType>,
  res: MedusaResponse<HttpTypes.VendorCustomerResponse>
) => {
  const { id } = req.params
  const add = req.validatedBody.add ?? []
  const remove = req.validatedBody.remove ?? []

  await linkCustomerGroupsToCustomerWorkflow(req.scope).run({
    input: { id, add, remove },
  })

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const {
    data: [customer],
  } = await query.graph({
    entity: "customer",
    fields: req.queryConfig.fields,
    filters: { id },
  })

  res.json({ customer })
}
