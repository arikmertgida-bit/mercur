import { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"

import { z } from "zod"

import { parseGraphRows } from "../../../utils/graph-rows"
import { QueryFilter } from "../../../utils/query-filter"

export {
  normalizeOrderPaymentCollections,
  withCartPaymentCollectionFields,
} from "../../utils/split-order-payment-status"

/**
 * `filterableFields` of the vendor order-child lists (claims, exchanges,
 * returns): an explicit `order_id` is ownership-checked, otherwise the list
 * is scoped through the seller's order link.
 */
export type OrderScopedFilterFields = QueryFilter & {
  order_id?: string | string[]
  seller_id?: string
}

export const validateSellerOrder = async (
  scope: MedusaContainer,
  sellerId: string,
  orderIdOrIds: string | string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const orderIds = Array.isArray(orderIdOrIds) ? orderIdOrIds : [orderIdOrIds]

  const { data: sellerOrders } = await query.graph({
    entity: "order_seller",
    filters: {
      seller_id: sellerId,
      order_id: orderIds,
    },
    fields: ["seller_id", "order_id"],
  })

  const foundOrderIds = new Set(sellerOrders.map((so) => so.order_id))
  const missingOrderIds = orderIds.filter((id) => !foundOrderIds.has(id))

  if (missingOrderIds.length > 0) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order with id: ${missingOrderIds.join(", ")} was not found`
    )
  }
}

const OrderItemRowSchema = z.object({ order_id: z.string(), item_id: z.string() })
const OrderIdRowSchema = z.object({ order_id: z.string() })

const listOrderItemRows = async (
  scope: MedusaContainer,
  filters: { item_id: string[]; order_id?: string }
): Promise<z.infer<typeof OrderItemRowSchema>[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_item",
    fields: ["order_id", "item_id"],
    filters,
  })
  return parseGraphRows(OrderItemRowSchema, data)
}

const throwMissingLineItem = (id: string): never => {
  throw new MedusaError(
    MedusaError.Types.NOT_FOUND,
    `Line item with id: ${id} was not found`
  )
}

/** Every line item belongs to an order of the seller. */
export const validateSellerOrderLineItems = async (
  scope: MedusaContainer,
  sellerId: string,
  lineItemIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(lineItemIds))
  if (!ids.length) {
    return
  }

  const rows = await listOrderItemRows(scope, { item_id: ids })
  const found = new Set(rows.map((row) => row.item_id))
  const missing = ids.find((id) => !found.has(id))
  if (missing) {
    throwMissingLineItem(missing)
  }

  await validateSellerOrder(
    scope,
    sellerId,
    Array.from(new Set(rows.map((row) => row.order_id)))
  )
}

/** Every line item is one of the order's own items. */
export const validateOrderLineItems = async (
  scope: MedusaContainer,
  orderId: string,
  lineItemIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(lineItemIds))
  if (!ids.length) {
    return
  }

  const rows = await listOrderItemRows(scope, { item_id: ids, order_id: orderId })
  const found = new Set(rows.map((row) => row.item_id))
  const missing = ids.find((id) => !found.has(id))
  if (missing) {
    throwMissingLineItem(missing)
  }
}

export type OrderChildEntity = "order_claim" | "order_exchange" | "return"

/** The order a claim, exchange or return was opened on. */
export const getOrderIdOf = async (
  scope: MedusaContainer,
  entity: OrderChildEntity,
  id: string
): Promise<string> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity,
    fields: ["order_id"],
    filters: { id },
  })
  const [row] = parseGraphRows(OrderIdRowSchema, data)
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Record with id: ${id} was not found`)
  }
  return row.order_id
}
