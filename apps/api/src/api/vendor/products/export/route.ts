import {
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { exportSellerProductsWorkflow } from "../../../../workflows/product-import-export/workflows/export-seller-products"
import { fetchSellerByAuthActorId } from "../helpers"
import type { SellerContextRequest } from "../../../../types/seller-context"

export const POST = async (
  req: SellerContextRequest,
  res: MedusaResponse<{ url: string }>
) => {
  if (!req.seller_context?.seller_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Authenticated seller not found"
    )
  }

  const seller = await fetchSellerByAuthActorId(
    req.seller_context.seller_id,
    req.scope
  )

  if (!seller) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Seller not found for the current user."
    )
  }

  const { result } = await exportSellerProductsWorkflow(req.scope).run({
    input: {
      seller_id: seller.id,
    },
  })

  res.json(result)
}
