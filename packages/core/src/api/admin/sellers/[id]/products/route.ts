import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { HttpTypes } from "@mercurjs/types";

import { sortProductOptions } from "../../../../utils";
import { AdminGetSellerProductsParamsType } from "../../validators";

export const GET = async (
  req: AuthenticatedMedusaRequest<AdminGetSellerProductsParamsType>,
  res: MedusaResponse<HttpTypes.AdminProductListResponse>,
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);

  const { data: sellerProducts } = await query.graph({
    entity: "product_seller",
    fields: ["product_id"],
    filters: {
      seller_id: req.params.id,
    },
  });

  const productIds = sellerProducts.map((entry) => entry.product_id);

  if (!productIds.length) {
    return res.json({
      products: [],
      count: 0,
      offset: req.queryConfig.pagination?.skip ?? 0,
      limit: req.queryConfig.pagination?.take ?? 0,
    });
  }

  const { data: products, metadata } = await query.graph({
    entity: "product",
    fields: req.queryConfig.fields,
    filters: {
      ...req.filterableFields,
      id: productIds,
    },
    pagination: req.queryConfig.pagination,
  });

  sortProductOptions(products);

  res.json({
    products,
    count: metadata?.count ?? products.length,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  });
};
