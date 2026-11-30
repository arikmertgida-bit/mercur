import { validateAndTransformBody } from "@medusajs/framework"
import { MiddlewareRoute } from "@medusajs/framework/http"

import { AdminSetGrant } from "./validators"

export const adminGrantsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["POST"],
    matcher: "/admin/admin-grants/:id",
    middlewares: [validateAndTransformBody(AdminSetGrant)],
  },
]
