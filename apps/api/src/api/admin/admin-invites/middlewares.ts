import { validateAndTransformBody } from "@medusajs/framework"
import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { AdminInviteUser } from "./validators"

// Medusa's invite names no rights, so whoever accepts it could do nothing;
// admin users are invited through /admin/admin-invites. Listing, resending,
// deleting and accepting stay on Medusa's routes.
const rejectRightlessInvite = (
  _req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): void => next(new MedusaError(MedusaError.Types.NOT_FOUND, "Route not found"))

export const adminInvitesMiddlewares: MiddlewareRoute[] = [
  {
    method: ["POST"],
    matcher: "/admin/admin-invites",
    middlewares: [validateAndTransformBody(AdminInviteUser)],
  },
  {
    method: ["POST"],
    matcher: "/admin/invites",
    middlewares: [rejectRightlessInvite],
  },
]
