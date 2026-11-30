import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ADMIN_FOUNDER_PROTECTED_CODE } from "@mercurjs/core/api/utils/admin-error-codes"
import { resolveFounderUserId } from "@mercurjs/core/api/utils/admin-users"

async function keepFounder(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> {
  try {
    if ((await resolveFounderUserId(req.scope)) === req.params.id) {
      return next(
        new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "The founder's account cannot be deleted.",
          ADMIN_FOUNDER_PROTECTED_CODE
        )
      )
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

export const adminUsersGuardMiddlewares: MiddlewareRoute[] = [
  {
    method: ["DELETE"],
    matcher: "/admin/users/:id",
    middlewares: [keepFounder],
  },
]
