import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import type { SellerContext } from "@mercurjs/core/types/seller-context"

// Vendor routes run behind ensureSellerMiddleware, which sets seller_context.
// The panels type-check these route files on their own (for the client route
// map), so the property is spelled out here instead of relying on core's
// express augmentation being part of whichever program reads the route.
export type SellerScoped = {
  seller_context?: SellerContext
}

export type SellerContextRequest = AuthenticatedMedusaRequest & SellerScoped
