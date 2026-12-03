import { z } from "zod"
import {
  createFindParams,
  createOperatorMap,
  createSelectParams,
  WithAdditionalData,
} from "@medusajs/medusa/api/utils/validators"
import {
  applyAndAndOrOperators,
  booleanString,
} from "@medusajs/medusa/api/utils/common-validators/common"
import { AdditionalData } from "@medusajs/framework/types"
import { isValidHandle } from "@medusajs/framework/utils"
import { JsonRecordSchema } from "../../../utils/json-schema"

const handleField = z
  .string()
  .optional()
  .refine((value) => !value || isValidHandle(value), {
    message: "Handle must contain URL safe characters",
  })

export type AdminProductCategoryParamsType = z.infer<
  typeof AdminProductCategoryParams
>
export const AdminProductCategoryParams = createSelectParams().merge(
  z.object({
    include_ancestors_tree: booleanString().optional(),
    include_descendants_tree: booleanString().optional(),
  })
)

const AdminProductCategoriesParamsFields = z.object({
  q: z.string().optional(),
  id: z.union([z.string(), z.array(z.string())]).optional(),
  handle: z.union([z.string(), z.array(z.string())]).optional(),
  parent_category_id: z.union([z.string(), z.array(z.string())]).optional(),
  is_active: booleanString().optional(),
  is_internal: booleanString().optional(),
  is_restricted: booleanString().optional(),
  include_ancestors_tree: booleanString().optional(),
  include_descendants_tree: booleanString().optional(),
  created_at: createOperatorMap().optional(),
  updated_at: createOperatorMap().optional(),
  deleted_at: createOperatorMap().optional(),
})

const AdminFindProductCategoriesParams = createFindParams({
  offset: 0,
  limit: 50,
}).merge(AdminProductCategoriesParamsFields)
/**
 * The list query as clients send it. Medusa's `applyAndAndOrOperators` types its
 * result as an open record, so the input is read off the fields before it.
 */
export type AdminProductCategoriesParamsInput = Partial<
  z.infer<typeof AdminFindProductCategoriesParams>
>

export type AdminProductCategoriesParamsType = z.infer<
  typeof AdminProductCategoriesParams
>
export const AdminProductCategoriesParams = AdminFindProductCategoriesParams.merge(
  applyAndAndOrOperators(AdminProductCategoriesParamsFields)
)

const ProductCategoryMedia = z.object({
  url: z.string(),
  is_thumbnail: z.boolean().optional(),
  is_banner: z.boolean().optional(),
  rank: z.number().optional(),
})

export type AdminCreateProductCategoryType = z.infer<
  typeof CreateProductCategory
> &
  AdditionalData
const CreateProductCategory = z.object({
  name: z.string(),
  description: z.string().optional(),
  handle: handleField,
  is_internal: z.boolean().optional(),
  is_active: z.boolean().optional(),
  is_restricted: z.boolean().optional(),
  parent_category_id: z.string().nullish(),
  attribute_ids: z.array(z.string()).optional(),
  metadata: JsonRecordSchema.nullish(),
  rank: z.number().nonnegative().optional(),
  media: z.array(ProductCategoryMedia).optional(),
  icon: z.string().nullish(),
})
export const AdminCreateProductCategory = WithAdditionalData(
  CreateProductCategory
)

export type AdminUpdateProductCategoryType = z.infer<
  typeof UpdateProductCategory
> &
  AdditionalData
const UpdateProductCategory = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  handle: handleField,
  is_internal: z.boolean().optional(),
  is_active: z.boolean().optional(),
  is_restricted: z.boolean().optional(),
  parent_category_id: z.string().nullish(),
  attribute_ids: z.array(z.string()).optional(),
  metadata: JsonRecordSchema.nullish(),
  rank: z.number().nonnegative().optional(),
  media: z.array(ProductCategoryMedia).optional(),
  icon: z.string().nullish(),
})
export const AdminUpdateProductCategory = WithAdditionalData(
  UpdateProductCategory
)

export type AdminBatchLinkProductsToCategoryType = z.infer<
  typeof AdminBatchLinkProductsToCategory
>
export const AdminBatchLinkProductsToCategory = z.object({
  add: z.array(z.string()).optional(),
  remove: z.array(z.string()).optional(),
})
