import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { batchPriceListPricesWorkflow } from "@medusajs/core-flows"
import { HttpTypes } from "@mercurjs/types"

import { getSellerId } from "../../../../../utils/seller-context"
import { planPriceListImport } from "../../../price-list-import"
import { VendorImportPriceListPricesType } from "../../../validators"

/**
 * Bulk price-list import from the panel's parsed CSV rows. `dry_run` answers
 * row by row and writes nothing; a save writes every row in one workflow, or
 * nothing when any row has an error (400 with the same rows). Prices the
 * file does not name stay as they are.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<VendorImportPriceListPricesType>,
  res: MedusaResponse<HttpTypes.VendorPriceListImportResponse>
) => {
  const priceListId = req.params.id
  const { rows, dry_run } = req.validatedBody

  const plan = await planPriceListImport(req.scope, {
    sellerId: getSellerId(req),
    priceListId,
    rows,
  })

  if (dry_run) {
    res.status(200).json(plan.response)
    return
  }

  if (plan.response.summary.error > 0) {
    res.status(400).json(plan.response)
    return
  }

  if (plan.create.length || plan.update.length) {
    await batchPriceListPricesWorkflow(req.scope).run({
      input: {
        data: {
          id: priceListId,
          create: plan.create,
          update: plan.update,
          delete: [],
        },
      },
    })
  }

  res.status(200).json(plan.response)
}
