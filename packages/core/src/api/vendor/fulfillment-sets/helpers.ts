import { MedusaContainer } from "@medusajs/framework"
import { IFulfillmentModuleService } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"

export const validateSellerFulfillmentSet = async (
  scope: MedusaContainer,
  sellerId: string,
  fulfillmentSetId: string
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [locationFulfillmentSet],
  } = await query.graph({
    entity: "location_fulfillment_set",
    filters: {
      fulfillment_set_id: fulfillmentSetId,
    },
    fields: ["stock_location_id"],
  })

  if (!locationFulfillmentSet) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Fulfillment set with id: ${fulfillmentSetId} was not found`
    )
  }

  const {
    data: [sellerStockLocation],
  } = await query.graph({
    entity: "stock_location_seller",
    filters: {
      stock_location_id: locationFulfillmentSet.stock_location_id,
      seller_id: sellerId,
    },
    fields: ["seller_id"],
  })

  if (!sellerStockLocation) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Fulfillment set with id: ${fulfillmentSetId} was not found`
    )
  }
}

export const refetchFulfillmentSet = async (
  scope: MedusaContainer,
  fulfillmentSetId: string,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [fulfillmentSet],
  } = await query.graph({
    entity: "fulfillment_set",
    filters: { id: fulfillmentSetId },
    fields,
  })

  return fulfillmentSet
}

/**
 * A service zone addressed through a fulfillment set must be one of that
 * set's own zones; the set's ownership is checked separately.
 */
export const validateFulfillmentSetServiceZone = async (
  scope: MedusaContainer,
  fulfillmentSetId: string,
  serviceZoneId: string
): Promise<void> => {
  const fulfillmentModuleService = scope.resolve<IFulfillmentModuleService>(
    Modules.FULFILLMENT
  )

  const fulfillmentSet = await fulfillmentModuleService.retrieveFulfillmentSet(
    fulfillmentSetId,
    { relations: ["service_zones"] }
  )

  if (!fulfillmentSet.service_zones.some((zone) => zone.id === serviceZoneId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Service zone with id: ${serviceZoneId} not found on fulfillment set`
    )
  }
}

/** Every geo zone id is one of the service zone's own geo zones. */
export const validateServiceZoneGeoZones = async (
  scope: MedusaContainer,
  serviceZoneId: string,
  geoZoneIds: string[]
): Promise<void> => {
  const fulfillmentModuleService = scope.resolve<IFulfillmentModuleService>(
    Modules.FULFILLMENT
  )

  const serviceZone = await fulfillmentModuleService.retrieveServiceZone(
    serviceZoneId,
    { relations: ["geo_zones"] }
  )
  const own = new Set(serviceZone.geo_zones.map((zone) => zone.id))
  const missing = geoZoneIds.find((id) => !own.has(id))

  if (missing) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Geo zone with id: ${missing} was not found`
    )
  }
}
