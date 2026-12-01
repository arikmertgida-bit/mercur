import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import {
  MemberPermissionTable,
  toMemberPermissionTable,
} from "../../../modules/permissions/member-areas"

/** The invite checkbox table and the role templates that prefill it. */
export const GET = async (
  _req: AuthenticatedMedusaRequest,
  res: MedusaResponse<MemberPermissionTable>
): Promise<void> => {
  res.json(toMemberPermissionTable())
}
