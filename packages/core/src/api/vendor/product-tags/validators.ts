import { z } from "zod"

import { applyAndAndOrOperators } from "@medusajs/medusa/api/utils/common-validators/common"
import {
  createFindParams,
  createSelectParams,
} from "@medusajs/medusa/api/utils/validators"

export type VendorGetProductTagParamsType = z.infer<
  typeof VendorGetProductTagParams
>
export const VendorGetProductTagParams = createSelectParams()

export const VendorGetProductTagsParamsFields = z.object({
  q: z.string().optional(),
  id: z.union([z.string(), z.array(z.string())]).optional(),
  value: z.union([z.string(), z.array(z.string())]).optional(),
})

const VendorFindProductTagsParams = createFindParams({
  limit: 20,
  offset: 0,
}).merge(VendorGetProductTagsParamsFields)
/**
 * The list query as clients send it. Medusa's `applyAndAndOrOperators` types its
 * result as an open record, so the input is read off the fields before it.
 */
export type VendorGetProductTagsParamsInput = Partial<
  z.infer<typeof VendorFindProductTagsParams>
>

export type VendorGetProductTagsParamsType = z.infer<
  typeof VendorGetProductTagsParams
>
export const VendorGetProductTagsParams = VendorFindProductTagsParams.merge(
  applyAndAndOrOperators(VendorGetProductTagsParamsFields)
)
