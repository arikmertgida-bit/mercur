import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"

import {
  excludeUnapprovedRequests,
  RequestableEntity,
  validateVisibleRequestRecords,
} from "../../../utils/request-visibility"
import { AndQueryFilter } from "../../../utils/query-filter"

/**
 * Medusa's own store routes list and read collections, tags and types. A
 * record a seller requested stays out of both until an admin accepts it;
 * these run after Medusa's query validation has set the list filters.
 */
const hideRequestedFromList =
  (entity: RequestableEntity) =>
  async (
    req: MedusaRequest<never, AndQueryFilter>,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ): Promise<void> => {
    try {
      req.filterableFields = await excludeUnapprovedRequests(
        req.scope,
        entity,
        req.filterableFields ?? {}
      )
      return next()
    } catch (error) {
      return next(error)
    }
  }

const ensureVisibleRecord =
  (entity: RequestableEntity) =>
  async (
    req: MedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ): Promise<void> => {
    try {
      await validateVisibleRequestRecords(req.scope, entity, [req.params.id])
      return next()
    } catch (error) {
      return next(error)
    }
  }

const routesFor = (path: string, entity: RequestableEntity): MiddlewareRoute[] => [
  {
    method: ["GET"],
    matcher: `/store/${path}`,
    middlewares: [hideRequestedFromList(entity)],
  },
  {
    method: ["GET"],
    matcher: `/store/${path}/:id`,
    middlewares: [ensureVisibleRecord(entity)],
  },
]

export const storeRequestedRecordsMiddlewares: MiddlewareRoute[] = [
  ...routesFor("collections", "product_collection"),
  ...routesFor("product-tags", "product_tag"),
  ...routesFor("product-types", "product_type"),
]
