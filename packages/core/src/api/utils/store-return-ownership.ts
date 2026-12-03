import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import { validateVisibleRequestRecords } from "../../utils/request-visibility"
import { parseGraphRows } from "../../utils/graph-rows"
import { validateSellerShippingOption } from "../vendor/shipping-options/helpers"
import { validateSellerStockLocations } from "../vendor/stock-locations/helpers"

const OrderSellerRowSchema = z.object({ seller_id: z.string() })

export type StoreReturnBodyIds = {
  order_id: string
  location_id?: string | null
  return_shipping?: { option_id?: string | null } | null
  items?: ReadonlyArray<{ reason_id?: string | null }> | null
}

/**
 * Medusa takes the return shipping option and stock location of a store
 * return as given: another store's option would price the return and send it
 * to that store's warehouse. Both must belong to the order's store, and a
 * return reason must be one customers can list. A foreign id answers the
 * same 404 as an unknown one.
 */
export const assertStoreReturnBodyOwned = async (
  scope: MedusaContainer,
  body: StoreReturnBodyIds
): Promise<void> => {
  const optionId = body.return_shipping?.option_id ?? undefined
  const locationId = body.location_id ?? undefined
  const reasonIds = (body.items ?? [])
    .map((item) => item.reason_id)
    .filter((id): id is string => !!id)

  await validateVisibleRequestRecords(scope, "return_reason", reasonIds)

  if (!optionId && !locationId) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_seller",
    fields: ["seller_id"],
    filters: { order_id: body.order_id },
  })
  const [orderSeller] = parseGraphRows(OrderSellerRowSchema, data)

  if (!orderSeller) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order with id: ${body.order_id} was not found`
    )
  }

  if (optionId) {
    await validateSellerShippingOption(scope, orderSeller.seller_id, optionId)
  }
  if (locationId) {
    await validateSellerStockLocations(scope, orderSeller.seller_id, [locationId])
  }
}
