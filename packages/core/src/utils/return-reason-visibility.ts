import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import { z } from "zod"

import CustomFieldsModuleService from "../modules/custom-fields/services/custom-fields-module-service"
import { parseGraphRows } from "./graph-rows"

const UNAPPROVED_REQUEST_STATUSES = ["pending", "rejected"] as const

/**
 * Return reasons submitted through the seller "Talep Et" (request) flow stay
 * hidden from customers (`/store/return-reasons`) and from other sellers
 * (`/vendor/return-reasons`) until an admin accepts the request — a return
 * reason with no `custom_fields` row at all was created directly by an admin
 * and is always visible.
 */
export async function getUnapprovedReturnReasonIds(
  container: MedusaContainer
): Promise<string[]> {
  const customFieldsService = container.resolve<CustomFieldsModuleService>(
    MercurModules.CUSTOM_FIELDS
  )

  const rows = await customFieldsService.list(
    "return_reason",
    { request_status: [...UNAPPROVED_REQUEST_STATUSES] },
    {}
  )

  return rows
    .map((row) => row["return_reason_id"])
    .filter((id): id is string => typeof id === "string")
}

const ReturnReasonIdRowSchema = z.object({ id: z.string() })

/**
 * A seller or customer may only use and read the return reasons they can
 * list. A pending or rejected request answers the same 404 as a reason that
 * does not exist.
 */
export async function validateVisibleReturnReasons(
  container: MedusaContainer,
  returnReasonIds: string[]
): Promise<void> {
  const ids = Array.from(new Set(returnReasonIds))
  if (!ids.length) {
    return
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data }, unapprovedIds] = await Promise.all([
    query.graph({
      entity: "return_reason",
      fields: ["id"],
      filters: { id: ids },
    }),
    getUnapprovedReturnReasonIds(container),
  ])

  const hidden = new Set(unapprovedIds)
  const visible = new Set(
    parseGraphRows(ReturnReasonIdRowSchema, data)
      .map((row) => row.id)
      .filter((id) => !hidden.has(id))
  )
  const missing = ids.find((id) => !visible.has(id))

  if (missing) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Return reason with id ${missing} was not found`
    )
  }
}
