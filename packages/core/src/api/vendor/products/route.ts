import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { AdditionalData } from "@medusajs/framework/types"
import { HttpTypes } from "@mercurjs/types"

import {
  createProductsWorkflow,
  type CreateProductsWorkflowInput,
} from "../../../workflows/product/workflows/create-products"
import { enrichProductAttributes } from "../../utils"
import {
  VendorCreateProductType,
  VendorGetProductsParamsInput,
  VendorGetProductsParamsType,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"
import { validateSellerShippingProfile } from "../shipping-profiles/helpers"
import { validateSellerStockLocations } from "../stock-locations/helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest<
    VendorGetProductsParamsInput,
    VendorGetProductsParamsType
  >,
  res: MedusaResponse<HttpTypes.VendorProductListResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: products, metadata } = await query.graph({
    entity: "product",
    fields: req.queryConfig.fields,
    filters: req.filterableFields,
    pagination: req.queryConfig.pagination,
  })

  await enrichProductAttributes(req.scope, products)

  res.json({
    products,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<VendorCreateProductType & AdditionalData>,
  res: MedusaResponse<HttpTypes.VendorProductResponse>
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const sellerId = getSellerId(req)

  const { additional_data, ...payload } = req.validatedBody

  await validateSellerShippingProfile(
    req.scope,
    sellerId,
    payload.shipping_profile_id
  )

  await validateSellerStockLocations(
    req.scope,
    sellerId,
    (payload.variants ?? []).flatMap((variant) =>
      (variant.inventory ?? []).map((level) => level.location_id)
    )
  )

  // Seller variants are always stock-tracked, even when created without a
  // stock entry: an untracked variant sells without limit once it is priced.
  const productInput: CreateProductsWorkflowInput["products"][number] = {
    ...payload,
    variants: payload.variants?.map((variant) => ({
      ...variant,
      manage_inventory: true,
    })),
    status: payload.status ?? ProductStatus.PROPOSED,
    seller_ids: [sellerId],
  }

  const { result } = await createProductsWorkflow(req.scope).run({
    input: {
      products: [productInput],
      created_by: sellerId,
      additional_data,
    },
  })

  const createdId = result[0].id

  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: req.queryConfig.fields,
    filters: { id: createdId },
  })

  await enrichProductAttributes(req.scope, [product])

  res.status(201).json({ product })
}
