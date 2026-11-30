import { validateAndTransformBody } from "@medusajs/framework"
import { MiddlewareRoute } from "@medusajs/framework/http"

import { AdminInviteUser } from "./validators"

export const adminInvitesMiddlewares: MiddlewareRoute[] = [
  {
    method: ["POST"],
    matcher: "/admin/admin-invites",
    middlewares: [validateAndTransformBody(AdminInviteUser)],
  },
]
