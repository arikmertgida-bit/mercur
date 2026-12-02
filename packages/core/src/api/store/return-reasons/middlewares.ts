import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { validateAndTransformQuery } from "@medusajs/framework"

import { validateVisibleReturnReasons } from "../../../utils/return-reason-visibility"
import { listTransformQueryConfig } from "./query-config"
import { StoreReturnReasonsParams } from "./validators"

/**
 * Medusa's native `/store/return-reasons/:id` would still read a reason the
 * list hides, so the same visibility rule runs in front of it.
 */
const ensureVisibleReturnReason = async (
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
): Promise<void> => {
  try {
    await validateVisibleReturnReasons(req.scope, [req.params.id])
    return next()
  } catch (error) {
    return next(error)
  }
}

export const storeReturnReasonsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/store/return-reasons",
    middlewares: [
      validateAndTransformQuery(StoreReturnReasonsParams, listTransformQueryConfig),
    ],
  },
  {
    method: ["GET"],
    matcher: "/store/return-reasons/:id",
    middlewares: [ensureVisibleReturnReason],
  },
]
