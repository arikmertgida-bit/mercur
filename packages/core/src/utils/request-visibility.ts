import type {
  IProductModuleService,
  MedusaContainer,
  ProductCategoryDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import { z } from "zod"

import CustomFieldsModuleService from "../modules/custom-fields/services/custom-fields-module-service"
import { parseGraphRows } from "./graph-rows"
import { AndQueryFilter, QueryFilter, QueryFilterValue } from "./query-filter"

/**
 * Records a seller can ask the platform for through the "Talep Et" request
 * flow. They carry a `custom_fields.request_status`; a record with no
 * custom_fields row was created by an admin.
 */
export const REQUESTABLE_ENTITIES = [
  "return_reason",
  "product_tag",
  "product_type",
  "product_category",
  "product_collection",
] as const

export type RequestableEntity = (typeof REQUESTABLE_ENTITIES)[number]

const UNAPPROVED_REQUEST_STATUSES = ["pending", "rejected"] as const

const ENTITY_LABELS: Record<RequestableEntity, string> = {
  return_reason: "Return reason",
  product_tag: "Product tag",
  product_type: "Product type",
  product_category: "Product category",
  product_collection: "Product collection",
}

const flattenCategoryIds = (categories: ProductCategoryDTO[]): string[] =>
  categories.flatMap((category) => [
    category.id,
    ...flattenCategoryIds(category.category_children ?? []),
  ])

/**
 * A category below a hidden one is hidden with it: the tree would otherwise
 * hang it under a parent nobody can see.
 */
const withCategoryDescendants = async (
  container: MedusaContainer,
  ids: string[]
): Promise<string[]> => {
  const productModule = container.resolve<IProductModuleService>(Modules.PRODUCT)
  const tree = await productModule.listProductCategories(
    { id: ids, include_descendants_tree: true },
    { select: ["id", "parent_category_id"] }
  )

  return Array.from(new Set([...ids, ...flattenCategoryIds(tree)]))
}

/**
 * A request stays hidden from every seller (the one who asked included) and
 * from customers until an admin accepts it.
 */
export async function getUnapprovedRequestIds(
  container: MedusaContainer,
  entity: RequestableEntity
): Promise<string[]> {
  const customFieldsService = container.resolve<CustomFieldsModuleService>(
    MercurModules.CUSTOM_FIELDS
  )

  const rows = await customFieldsService.list(
    entity,
    { request_status: [...UNAPPROVED_REQUEST_STATUSES] },
    {}
  )

  const ids = rows
    .map((row) => row[`${entity}_id`])
    .filter((id): id is string => typeof id === "string")

  if (entity === "product_category" && ids.length) {
    return withCategoryDescendants(container, ids)
  }

  return ids
}

const QueryFilterScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.date(),
  z.null(),
])
const QueryFilterValueSchema: z.ZodType<QueryFilterValue> = z.lazy(() =>
  z.union([QueryFilterScalarSchema, z.array(QueryFilterValueSchema), QueryFilterSchema])
)
const QueryFilterSchema: z.ZodType<QueryFilter> = z.lazy(() =>
  z.record(z.string(), QueryFilterValueSchema.optional())
)
const AndClausesSchema = z.array(QueryFilterSchema).optional()

/**
 * Adds the "not hidden" clause next to the client's own filters, so an `id`
 * filter the client sent still applies. Route filters arrive as an open
 * record; they are read back as a query filter first.
 */
export const excludeIds = <TFilter>(
  filters: TFilter,
  hiddenIds: string[]
): AndQueryFilter => {
  const parsed = QueryFilterSchema.parse(filters)
  if (!hiddenIds.length) {
    return parsed
  }

  return {
    ...parsed,
    $and: [...(AndClausesSchema.parse(parsed.$and) ?? []), { id: { $nin: hiddenIds } }],
  }
}

export async function excludeUnapprovedRequests<TFilter>(
  container: MedusaContainer,
  entity: RequestableEntity,
  filters: TFilter
): Promise<AndQueryFilter> {
  return excludeIds(filters, await getUnapprovedRequestIds(container, entity))
}

const IdRowSchema = z.object({ id: z.string() })

/**
 * Reading or using a record is allowed only when it could be listed: a
 * pending or rejected request answers the same 404 as a record that does not
 * exist.
 */
export async function validateVisibleRequestRecords(
  container: MedusaContainer,
  entity: RequestableEntity,
  recordIds: string[]
): Promise<void> {
  const ids = Array.from(new Set(recordIds))
  if (!ids.length) {
    return
  }

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data }, unapprovedIds] = await Promise.all([
    query.graph({
      entity,
      fields: ["id"],
      filters: { id: ids },
    }),
    getUnapprovedRequestIds(container, entity),
  ])

  const hidden = new Set(unapprovedIds)
  const visible = new Set(
    parseGraphRows(IdRowSchema, data)
      .map((row) => row.id)
      .filter((id) => !hidden.has(id))
  )
  const missing = ids.find((id) => !visible.has(id))

  if (missing) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `${ENTITY_LABELS[entity]} with id ${missing} was not found`
    )
  }
}

type CategoryNode = {
  id?: string
  is_active?: boolean
  is_internal?: boolean
  category_children?: CategoryNode[] | null
}

/**
 * `*category_children` is loaded as a relation, so the list filters never
 * reach it. Children the reader may not see are dropped at every depth;
 * customers additionally only see active, public children.
 */
export const pruneCategoryChildren = (
  category: CategoryNode,
  hiddenIds: ReadonlySet<string>,
  { publicOnly }: { publicOnly: boolean }
): void => {
  if (!Array.isArray(category.category_children)) {
    return
  }

  category.category_children = category.category_children.filter(
    (child) =>
      !(child.id && hiddenIds.has(child.id)) &&
      !(publicOnly && (child.is_active === false || child.is_internal === true))
  )

  for (const child of category.category_children) {
    pruneCategoryChildren(child, hiddenIds, { publicOnly })
  }
}
