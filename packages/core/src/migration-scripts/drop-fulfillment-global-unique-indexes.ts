import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { forEachInSequence, STEP, StepOutcome } from "../utils/sequential"

const INDEXES_TO_DROP = [
  "IDX_fulfillment_set_name_unique",
  "IDX_shipping_profile_name_unique",
  "IDX_service_zone_name_unique",
  // Customer groups are seller-scoped in Mercur, so two sellers may each have a
  // group with the same name. Drop the global unique index on customer_group.name
  // (both historical names Medusa has used across versions).
  "IDX_customer_group_name",
  "IDX_customer_group_name_unique",
] as const

export default async function dropFulfillmentGlobalUniqueIndexes({
  container,
}: ExecArgs) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

  await knex.transaction(async (trx) => {
    await forEachInSequence(INDEXES_TO_DROP, async (indexName): Promise<StepOutcome> => {
      await trx.raw(`DROP INDEX IF EXISTS "${indexName}"`)
      return STEP.continue
    })
  })
}
