import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework"

import { VendorSelectSellerType } from "../validators"

/** Membership of `seller_id` is checked by `requireSellerOwned` in middlewares.ts. */
export const POST = async (
  req: AuthenticatedMedusaRequest<VendorSelectSellerType>,
  res: MedusaResponse
) => {
  const { seller_id } = req.validatedBody

  if (req.session?.auth_context) {
    req.session.seller_id = seller_id
  }

  res.json({ success: true, seller_id })
}
