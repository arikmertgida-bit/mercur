import { z } from "zod"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  forEachInSequence,
  STEP,
  walkKeysetPages,
} from "@mercurjs/core/utils/sequential"

const BATCH_SIZE = 500

const DriftRowSchema = z.object({
  id: z.string(),
  actual_customer: z.number().int(),
  actual_seller: z.number().int(),
})

type DriftRow = z.infer<typeof DriftRowSchema>

export default async function reconcileUnreadCounts(
  container: MedusaContainer
) {
  const logger = container.resolve("logger")
  const pgConnection = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

  try {
    let totalCorrected = 0

    // Only drifted conversations are selected and each page is corrected
    // before the next is read, so the next page is "after the last id seen":
    // an offset would skip as many drifted rows as the page just fixed.
    const fetchDriftPage = async (afterId: string | null): Promise<DriftRow[]> => {
      const { rows } = await pgConnection.raw(`
        SELECT
          c.id,
          c.unread_count_customer AS stored_customer,
          c.unread_count_seller AS stored_seller,
          COALESCE(SUM(CASE WHEN m.sender_type = 'seller' AND m.read_at IS NULL THEN 1 ELSE 0 END), 0)::int AS actual_customer,
          COALESCE(SUM(CASE WHEN m.sender_type = 'customer' AND m.read_at IS NULL THEN 1 ELSE 0 END), 0)::int AS actual_seller
        FROM conversation c
        LEFT JOIN message m ON m.conversation_id = c.id AND m.deleted_at IS NULL
        WHERE c.deleted_at IS NULL AND c.id > ?
        GROUP BY c.id, c.unread_count_customer, c.unread_count_seller
        HAVING
          c.unread_count_customer != COALESCE(SUM(CASE WHEN m.sender_type = 'seller' AND m.read_at IS NULL THEN 1 ELSE 0 END), 0)
          OR c.unread_count_seller != COALESCE(SUM(CASE WHEN m.sender_type = 'customer' AND m.read_at IS NULL THEN 1 ELSE 0 END), 0)
        ORDER BY c.id
        LIMIT ?
      `, [afterId ?? "", BATCH_SIZE])
      return z.array(DriftRowSchema).parse(rows ?? [])
    }

    await walkKeysetPages(BATCH_SIZE, fetchDriftPage, async (rows) => {
      await forEachInSequence(rows, async (row) => {
        await pgConnection.raw(`
          UPDATE conversation
          SET unread_count_customer = ?, unread_count_seller = ?, updated_at = NOW()
          WHERE id = ?
        `, [row.actual_customer, row.actual_seller, row.id])
        return STEP.continue
      })
      totalCorrected += rows.length
      return STEP.continue
    })

    if (totalCorrected === 0) {
      logger.debug("Messaging: reconcile-unread-counts — no drift detected")
      return
    }

    logger.info(
      `Messaging: reconcile-unread-counts corrected ${totalCorrected} conversation(s)`
    )
  } catch (err) {
    logger.error(
      `Messaging: reconcile-unread-counts error: ${err instanceof Error ? err.message : String(err)}`
    )
  }
}

export const config = {
  name: "messaging-reconcile-unread-counts",
  schedule: "0 3 * * *", // Daily at 3 AM
}
