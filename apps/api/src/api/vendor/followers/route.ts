import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { Query } from "@medusajs/framework"
import type {} from "@mercurjs/core/types/seller-context"

import sellerFollowLink from "../../../links/seller-follow-link"
import {
  SellerFollowerLinkRowSchema,
  extractAvatarPosition,
  extractAvatarUrl,
  parseRows,
  type ImagePosition,
} from "../../../lib/graph-schemas"
import { resolveOrderCountsByCustomer, resolveReviewStatsByCustomer } from "./helpers"

export type VendorFollowerListItem = {
  customer_id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  avatar_url: string | null
  avatar_position: ImagePosition | null
  followed_at: string | Date
  orders_count: number
  reviews_count: number
  reviews_average_rating: number | null
}

export type VendorFollowersListResponse = {
  followers: VendorFollowerListItem[]
  count: number
  offset: number
  limit: number
}

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<VendorFollowersListResponse>
) => {
  if (!req.seller_context?.seller_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Authenticated seller not found"
    )
  }
  const sellerId = req.seller_context.seller_id

  const query = req.scope.resolve<Query>(ContainerRegistrationKeys.QUERY)

  const { data: linkRows, metadata } = await query.graph({
    entity: sellerFollowLink.entryPoint,
    fields: req.queryConfig.fields,
    filters: { seller_id: sellerId },
    pagination: req.queryConfig.pagination,
  })

  const follows = parseRows(SellerFollowerLinkRowSchema, linkRows).flatMap(
    (row) => {
      const follow = row.seller_follower
      const customer = follow?.customer
      return follow && customer ? [{ follow, customer }] : []
    }
  )

  const customerIds = follows.map(({ customer }) => customer.id)

  const [ordersCountByCustomer, reviewStatsByCustomer] = await Promise.all([
    resolveOrderCountsByCustomer(query, sellerId, customerIds),
    resolveReviewStatsByCustomer(query, sellerId, customerIds),
  ])

  const followers: VendorFollowerListItem[] = follows.map(({ follow, customer }) => {
    const stats = reviewStatsByCustomer[customer.id]

    return {
      customer_id: customer.id,
      email: customer.email,
      first_name: customer.first_name,
      last_name: customer.last_name,
      avatar_url: extractAvatarUrl(customer.metadata) ?? null,
      avatar_position: extractAvatarPosition(customer.metadata),
      followed_at: follow.created_at,
      orders_count: ordersCountByCustomer[customer.id] ?? 0,
      reviews_count: stats?.count ?? 0,
      reviews_average_rating: stats?.average ?? null,
    }
  })

  res.json({
    followers,
    count: metadata?.count ?? 0,
    offset: metadata?.skip ?? 0,
    limit: metadata?.take ?? 0,
  })
}
