import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  MemberPermissionTable,
  toMemberPermissionTable,
} from "../../../modules/permissions/member-areas"

/** The table a store's members are granted from; admins only read it. */
export const GET = async (
  _req: AuthenticatedMedusaRequest,
  res: MedusaResponse<MemberPermissionTable>
): Promise<void> => {
  res.json(toMemberPermissionTable())
}
