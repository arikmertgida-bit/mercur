import { MedusaContainer } from "@medusajs/framework"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { z } from "zod"

import { parseGraphRows } from "../../../utils/graph-rows"

const StockLocationLinkRowSchema = z.object({
  stock_location_id: z.string().optional(),
})

export const validateSellerStockLocations = async (
  scope: MedusaContainer,
  sellerId: string,
  stockLocationIds: string[]
) => {
  const ids = Array.from(new Set(stockLocationIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: links } = await query.graph({
    entity: "stock_location_seller",
    filters: {
      seller_id: sellerId,
      stock_location_id: ids,
    },
    fields: ["stock_location_id"],
  })

  const owned = new Set(
    parseGraphRows(StockLocationLinkRowSchema, links).map(
      (link) => link.stock_location_id
    )
  )
  const missing = ids.find((id) => !owned.has(id))

  if (missing) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Stock location with id: ${missing} was not found`
    )
  }
}

export const validateSellerStockLocation = (
  scope: MedusaContainer,
  sellerId: string,
  stockLocationId: string
) => validateSellerStockLocations(scope, sellerId, [stockLocationId])

export const refetchStockLocation = async (
  scope: MedusaContainer,
  stockLocationId: string,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [stockLocation],
  } = await query.graph({
    entity: "stock_location",
    filters: { id: stockLocationId },
    fields,
  })

  return stockLocation
}

const StockLocationAddressRowSchema = z.object({ address_id: z.string().nullish() })

/** An address id is the address of one of the seller's own stock locations. */
export const validateSellerStockLocationAddresses = async (
  scope: MedusaContainer,
  sellerId: string,
  addressIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(addressIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "stock_location_seller",
    filters: { seller_id: sellerId },
    fields: ["stock_location_id"],
  })
  const locationIds = parseGraphRows(StockLocationLinkRowSchema, links)
    .map((link) => link.stock_location_id)
    .filter((id): id is string => !!id)

  const owned = new Set<string>()
  if (locationIds.length) {
    const { data } = await query.graph({
      entity: "stock_location",
      filters: { id: locationIds },
      fields: ["id", "address_id"],
    })
    for (const row of parseGraphRows(StockLocationAddressRowSchema, data)) {
      if (row.address_id) {
        owned.add(row.address_id)
      }
    }
  }

  const missing = ids.find((id) => !owned.has(id))
  if (missing) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Stock location address with id: ${missing} was not found`
    )
  }
}
