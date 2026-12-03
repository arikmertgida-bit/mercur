import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { validateAndTransformQuery } from "@medusajs/framework"

import { storeProductCategoryQueryConfig } from "./query-config"
import {
  StoreGetProductCategoriesParams,
  StoreProductCategoryParams,
} from "./validators"

const applyCategoryFilters = (
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields = {
    ...req.filterableFields,
    is_active: true,
    is_internal: false,
  }
  next()
}

export const storeProductCategoriesMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/store/product-categories",
    middlewares: [
      validateAndTransformQuery(
        StoreGetProductCategoriesParams,
        storeProductCategoryQueryConfig.list
      ),
      applyCategoryFilters,
    ],
  },
  {
    method: ["GET"],
    matcher: "/store/product-categories/:id",
    middlewares: [
      validateAndTransformQuery(
        StoreProductCategoryParams,
        storeProductCategoryQueryConfig.retrieve
      ),
      applyCategoryFilters,
    ],
  },
]
