import { MedusaResponse } from "@medusajs/framework"
import { PermissionMap, PermissionRequirement } from "@mercurjs/types"

import { satisfiesRight } from "../../permissions/registry"

const PAYMENT_DETAILS_VIEW: PermissionRequirement = {
  key: "sellers.payment_details",
  right: "view",
}

/**
 * Response keys an admin user only sees with the named right. A store's bank
 * details hang off the seller, which many routes can reach through `fields`,
 * so they are cut from the body instead of from each route.
 */
const RESTRICTED_RESPONSE_FIELDS: Record<string, PermissionRequirement> = {
  payment_details: PAYMENT_DETAILS_VIEW,
  payout_account: PAYMENT_DETAILS_VIEW,
}

export function restrictedFieldsFor(permissions: PermissionMap): Set<string> {
  return new Set(
    Object.entries(RESTRICTED_RESPONSE_FIELDS)
      .filter(([, { key, right }]) => !satisfiesRight(permissions[key], right))
      .map(([field]) => field)
  )
}

export function redactRestrictedFields(
  res: MedusaResponse,
  permissions: PermissionMap
): void {
  const restricted = restrictedFieldsFor(permissions)
  if (!restricted.size) {
    return
  }

  res.json = (body) =>
    res
      .type("application/json")
      .send(
        JSON.stringify(body, (key, value) =>
          restricted.has(key) ? undefined : value
        )
      )
}
