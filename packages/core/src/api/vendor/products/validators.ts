import { z } from "zod"
import { AttributeType, MercurFeatureFlags, ProductStatus } from "@mercurjs/types"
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
import { FeatureFlag, isPresent } from "@medusajs/framework/utils"
import {
  sanitizeNullableRichText,
  sanitizeOptionalRichText,
} from "../../../utils/sanitize-rich-text"
import { JsonRecordSchema } from "../../../utils/json-schema"

const statusEnum = z.nativeEnum(ProductStatus)

const IdFilterSchema = z.union([z.string(), z.array(z.string())])

const VendorGetProductsParamsFields = z.object({
  q: z.string().optional(),
  id: z.union([z.string(), z.array(z.string())]).optional(),
  title: z.string().optional(),
  handle: z.string().optional(),
  status: statusEnum.array().optional(),
  collection_id: z.union([z.string(), z.array(z.string())]).optional(),
  type_id: z.union([z.string(), z.array(z.string())]).optional(),
  category_id: IdFilterSchema.optional(),
  tag_id: IdFilterSchema.optional(),
  // Products with a price in the list; the route reshapes it into an id filter.
  price_list_id: IdFilterSchema.optional(),
  sku: z.string().optional(),
  ean: z.string().optional(),
  upc: z.string().optional(),
  barcode: z.string().optional(),
  created_at: createOperatorMap().optional(),
  updated_at: createOperatorMap().optional(),
  deleted_at: createOperatorMap().optional(),
})

const VendorFindProductsParams = createFindParams({
  offset: 0,
  limit: 50,
}).merge(VendorGetProductsParamsFields)
/**
 * The list query as clients send it. Medusa's `applyAndAndOrOperators` types its
 * result as an open record, so the input is read off the fields before it.
 */
export type VendorGetProductsParamsInput = Partial<
  z.infer<typeof VendorFindProductsParams>
>

export type VendorGetProductsParamsType = z.infer<typeof VendorGetProductsParams>
export const VendorGetProductsParams = VendorFindProductsParams.merge(
  applyAndAndOrOperators(VendorGetProductsParamsFields)
)
  .transform((data) => {
    const res: typeof data & {
      tags?: { id: string | string[] }
      categories?: { id: string | string[] }
    } = { ...data }

    // `data` loses its field types through Medusa's operator merge, so the
    // already-validated id filters are re-read through their own schema.
    const tagId = IdFilterSchema.safeParse(data.tag_id)
    if (isPresent(data.tag_id) && tagId.success) {
      res.tags = { id: tagId.data }
      delete res.tag_id
    }

    const categoryId = IdFilterSchema.safeParse(data.category_id)
    if (isPresent(data.category_id) && categoryId.success) {
      res.categories = { id: categoryId.data }
      delete res.category_id
    }

    return res
  })

export type VendorGetProductParamsType = z.infer<typeof VendorGetProductParams>
export const VendorGetProductParams = createSelectParams()

const IdAssociation = z.object({ id: z.string() })

const VariantPricesInput = z.array(
  z.object({ amount: z.number().nonnegative(), currency_code: z.string() })
)

// Stock for the seller's own locations; the routes check every `location_id`
// against `stock_location_seller` before anything is written.
const VariantInventoryInput = z.array(
  z.object({
    location_id: z.string(),
    quantity: z.number().int().nonnegative(),
  })
)

const CreateProductVariant = z
  .object({
    title: z.string(),
    sku: z.string().optional(),
    ean: z.string().optional(),
    upc: z.string().optional(),
    isbn: z.string().optional(),
    asin: z.string().optional(),
    gtin: z.string().optional(),
    barcode: z.string().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    variant_rank: z.number().optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    metadata: JsonRecordSchema.optional(),
    options: z.record(z.string(), z.string()).optional(),
    prices: VariantPricesInput.optional(),
    inventory: VariantInventoryInput.optional(),
  })
  .strict()

// `sku` is deliberately absent here (mirroring `VendorUpdateProductVariant`
// below): it is permanently read-only once a variant exists — the vendor UI
// never sends it through a whole-product update, and `.strict()` rejects
// any request that still tries to.
const UpdateProductVariant = z
  .object({
    id: z.string().optional(),
    title: z.string().optional(),
    ean: z.string().nullish(),
    upc: z.string().nullish(),
    isbn: z.string().nullish(),
    asin: z.string().nullish(),
    gtin: z.string().nullish(),
    barcode: z.string().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    thumbnail: z.string().nullish(),
    variant_rank: z.number().optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    metadata: JsonRecordSchema.nullish(),
    options: z.record(z.string(), z.string()).optional(),
  })
  .strict()

const AttributeTypeEnum = z.nativeEnum(AttributeType)

const AttributeScalar = z.union([z.string(), z.number(), z.boolean()])
const UnifiedProductAttributeInput = z.union([
  z
    .object({
      id: z.string(),
      value_ids: z.array(z.string()).optional(),
      value: AttributeScalar.optional(),
    })
    .strict(),
  z
    .object({
      title: z.string().min(1),
      type: AttributeTypeEnum.optional(),
      values: z.array(z.string()).optional(),
      value: AttributeScalar.optional(),
      is_variant_axis: z.boolean().optional(),
      is_filterable: z.boolean().optional(),
      is_required: z.boolean().optional(),
      description: z.string().nullish(),
      metadata: JsonRecordSchema.nullish(),
    })
    .strict(),
])

export type VendorCreateProductType = z.infer<typeof CreateProduct> &
  AdditionalData
const CreateProduct = z
  .object({
    title: z.string(),
    subtitle: z.string().optional(),
    description: z
      .string()
      .optional()
      .transform(sanitizeOptionalRichText)
      .optional(),
    status: statusEnum.optional(),
    is_giftcard: booleanString().optional().default(false),
    discountable: booleanString().optional().default(true),
    images: z.array(z.object({ url: z.string() })).optional(),
    thumbnail: z.string().optional(),
    handle: z.string().optional(),
    external_id: z.string().optional(),
    type_id: z.string().optional(),
    collection_id: z.string().optional(),
    categories: z.array(IdAssociation).optional(),
    tags: z.array(IdAssociation).optional(),
    options: z
      .array(z.object({ title: z.string(), values: z.array(z.string()) }))
      .optional(),
    attributes: z.array(UnifiedProductAttributeInput).optional(),
    variants: z.array(CreateProductVariant).optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    shipping_profile_id: z.string().min(1),
    metadata: JsonRecordSchema.optional(),
  })
  .strict()
export const VendorCreateProduct = WithAdditionalData(
  CreateProduct,
  (schema) =>
    schema.superRefine((data, ctx) => {
      if (
        data.status !== undefined &&
        FeatureFlag.isFeatureEnabled(MercurFeatureFlags.PRODUCT_REQUEST) &&
        data.status !== ProductStatus.DRAFT &&
        data.status !== ProductStatus.PROPOSED
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["status"],
          message: `When the product request flow is enabled, status must be one of: ${ProductStatus.DRAFT}, ${ProductStatus.PROPOSED}.`,
        })
      }
    }),
)

export type VendorUpdateProductType = z.infer<typeof UpdateProduct> &
  AdditionalData
const UpdateProduct = z
  .object({
    title: z.string().optional(),
    subtitle: z.string().nullish(),
    description: z
      .string()
      .nullish()
      .transform(sanitizeNullableRichText)
      .optional(),
    discountable: booleanString().optional(),
    is_giftcard: booleanString().optional(),
    images: z
      .array(z.object({ id: z.string().optional(), url: z.string() }))
      .optional(),
    thumbnail: z.string().nullish(),
    // The product handle column is required: unlike the other fields it can
    // be changed but never cleared (Medusa's own validator is the same).
    handle: z.string().optional(),
    external_id: z.string().nullish(),
    type_id: z.string().nullish(),
    collection_id: z.string().nullish(),
    categories: z.array(IdAssociation).optional(),
    tags: z.array(IdAssociation).optional(),
    options: z
      .array(z.object({ title: z.string(), values: z.array(z.string()) }))
      .optional(),
    variants: z.array(UpdateProductVariant).optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    shipping_profile_id: z.string().min(1).optional(),
    metadata: JsonRecordSchema.nullish(),
  })
  .strict()
export const VendorUpdateProduct = WithAdditionalData(UpdateProduct)

/** The product fields a staged product change may update. */
export const VendorProductUpdateFields = UpdateProduct

const VendorGetProductVariantsParamsFields = z.object({
  q: z.string().optional(),
  manage_inventory: booleanString().optional(),
  allow_backorder: booleanString().optional(),
  created_at: createOperatorMap().optional(),
  updated_at: createOperatorMap().optional(),
})

export type VendorGetProductVariantsParamsType = z.infer<
  typeof VendorGetProductVariantsParams
>
export const VendorGetProductVariantsParams = createFindParams({
  offset: 0,
  limit: 50,
})
  .merge(VendorGetProductVariantsParamsFields)
  .merge(applyAndAndOrOperators(VendorGetProductVariantsParamsFields))

export type VendorGetProductVariantParamsType = z.infer<
  typeof VendorGetProductVariantParams
>
export const VendorGetProductVariantParams = createSelectParams()

export type VendorAddProductVariantType = z.infer<typeof VendorAddProductVariant>
export const VendorAddProductVariant = z
  .object({
    title: z.string(),
    sku: z.string().optional(),
    ean: z.string().optional(),
    upc: z.string().optional(),
    isbn: z.string().optional(),
    asin: z.string().optional(),
    gtin: z.string().optional(),
    barcode: z.string().optional(),
    hs_code: z.string().optional(),
    mid_code: z.string().optional(),
    variant_rank: z.number().optional(),
    weight: z.number().optional(),
    length: z.number().optional(),
    height: z.number().optional(),
    width: z.number().optional(),
    origin_country: z.string().optional(),
    material: z.string().optional(),
    allow_backorder: z.boolean().optional(),
    manage_inventory: z.boolean().optional(),
    thumbnail: z.string().optional(),
    metadata: JsonRecordSchema.optional(),
    options: z.record(z.string(), z.string()).optional(),
    prices: VariantPricesInput.optional(),
    inventory: VariantInventoryInput.optional(),
  })
  .strict()

export type VendorUpdateProductVariantType = z.infer<
  typeof VendorUpdateProductVariant
>
// `sku`/`ean`/`upc`/`barcode` are deliberately absent here (unlike
// `CreateProductVariant`/`VendorAddProductVariant`): these identifiers are
// permanently read-only once a variant exists — the vendor UI never sends
// them, and `.strict()` below rejects any request that still tries to.
export const VendorUpdateProductVariant = z
  .object({
    title: z.string().optional(),
    isbn: z.string().nullish(),
    asin: z.string().nullish(),
    gtin: z.string().nullish(),
    hs_code: z.string().nullish(),
    mid_code: z.string().nullish(),
    thumbnail: z.string().nullish(),
    variant_rank: z.number().optional(),
    weight: z.number().nullish(),
    length: z.number().nullish(),
    height: z.number().nullish(),
    width: z.number().nullish(),
    origin_country: z.string().nullish(),
    material: z.string().nullish(),
    allow_backorder: z.boolean().optional(),
    manage_inventory: z.boolean().optional(),
    metadata: JsonRecordSchema.nullish(),
    options: z.record(z.string(), z.string()).optional(),
    prices: z
      .array(
        z.object({
          id: z.string().optional(),
          amount: z.number(),
          currency_code: z.string(),
        })
      )
      .optional(),
    images: z
      .object({
        add: z.array(z.string()).optional(),
        remove: z.array(z.string()).optional(),
      })
      .optional(),
  })
  .strict()

const CancelProductChange = z
  .object({
    internal_note: z.string().optional(),
  })
  .strict()

export type VendorCancelProductChangeType = z.infer<
  typeof CancelProductChange
> &
  AdditionalData
export const VendorCancelProductChange = WithAdditionalData(CancelProductChange)

const VendorBatchAttributeScalar = z.union([
  z.string(),
  z.number(),
  z.boolean(),
])
const VendorBatchAttributeAdd = z.union([
  z
    .object({
      id: z.string(),
      value_ids: z.array(z.string()).optional(),
      value: VendorBatchAttributeScalar.optional(),
    })
    .strict(),
  z
    .object({
      title: z.string().min(1),
      type: AttributeTypeEnum.optional(),
      values: z.array(z.string()).optional(),
      value: VendorBatchAttributeScalar.optional(),
      is_variant_axis: z.boolean().optional(),
      is_filterable: z.boolean().optional(),
      is_required: z.boolean().optional(),
      description: z.string().nullish(),
      metadata: JsonRecordSchema.nullish(),
    })
    .strict()
    .refine(
      (v) => !v.is_variant_axis || (v.type ?? AttributeType.MULTI_SELECT) === AttributeType.MULTI_SELECT,
      {
        message: "vendor_error.variant_axis_multi_select_only",
        path: ["is_variant_axis"],
      },
    )
    .refine(
      (v) =>
        v.is_variant_axis ||
        v.type !== undefined ||
        typeof v.value === "boolean",
      {
        message: "vendor_error.inline_attribute_requires_type",
        path: ["type"],
      },
    ),
])
const VendorBatchAttributeUpdate = z
  .object({
    id: z.string(),
    title: z.string().optional(),
    add: z
      .array(z.union([z.string(), z.object({ value: z.string() }).strict()]))
      .optional(),
    remove: z.array(z.string()).optional(),
    value_ids: z.array(z.string()).optional(),
    order: z.array(z.string()).optional(),
    value: VendorBatchAttributeScalar.optional(),
  })
  .strict()
  .refine((v) => !v.value_ids || (!v.add && !v.remove), {
    message:
      "value_ids replaces the whole selection and cannot be combined with add or remove",
    path: ["value_ids"],
  })

export type VendorBatchProductAttributesType = z.infer<
  typeof VendorBatchProductAttributes
>
export const VendorBatchProductAttributes = z
  .object({
    add: z.array(VendorBatchAttributeAdd).optional(),
    remove: z.array(z.string()).optional(),
    update: z.array(VendorBatchAttributeUpdate).optional(),
  })
  .strict()
