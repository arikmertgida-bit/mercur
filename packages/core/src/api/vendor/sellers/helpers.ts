import { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { z } from "zod"

import { parseGraphRows } from "../../../utils/graph-rows"

const SellerMemberRowSchema = z.object({ seller_id: z.string() })

/** The signed-in member belongs to every one of the given sellers. */
export const validateMemberOfSellers = async (
  scope: MedusaContainer,
  memberId: string,
  sellerIds: string[]
): Promise<void> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph(
    {
      entity: "seller_member",
      fields: ["id", "seller_id", "member_id"],
      filters: { seller_id: sellerIds, member_id: memberId },
    },
    { cache: { enable: true } }
  )

  const memberOf = new Set(
    parseGraphRows(SellerMemberRowSchema, data).map((row) => row.seller_id)
  )

  if (!memberId || sellerIds.some((id) => !memberOf.has(id))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "You are not a member of this seller account"
    )
  }
}
