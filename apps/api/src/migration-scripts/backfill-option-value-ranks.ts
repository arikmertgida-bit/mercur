import type {
  ExecArgs,
  IProductModuleService,
  UpdateProductOptionValueDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { ProductAttributeModuleService } from "@mercurjs/core/modules/product-attribute"
import { compareRankedNames } from "@mercurjs/core/utils/option-value-order"
import { MercurModules } from "@mercurjs/types"

type OptionValueRow = {
  id: string
  value: string
  option_id?: string | null
  rank?: number | null
}

// Medusa stores `rank` on the value but its update DTO does not declare it.
type OptionValueUpdate = UpdateProductOptionValueDTO & { rank: number }

const groupBy = <TRow>(
  rows: TRow[],
  keyOf: (row: TRow) => string | null | undefined
): Map<string, TRow[]> => {
  const groups = new Map<string, TRow[]>()
  for (const row of rows) {
    const key = keyOf(row)
    if (!key) continue
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  return groups
}

/**
 * Option values were stored without a rank, so product pages showed sizes in a
 * random order. New values get theirs on write; this ranks the ones stored
 * before: a catalog attribute's values by their catalog rank, any other by
 * number, by the clothing size scale and otherwise by when they were added.
 * Values that already have distinct ranks are left alone.
 */
export default async function backfillOptionValueRanks({
  container,
}: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const productService = container.resolve<IProductModuleService>(
    Modules.PRODUCT
  )
  const attributeService = container.resolve<ProductAttributeModuleService>(
    MercurModules.PRODUCT_ATTRIBUTE
  )

  const optionValues: OptionValueRow[] =
    await productService.listProductOptionValues({}, { take: null })
  // Attributes left behind by deleted products mirror options that are gone.
  const attributeValues = await attributeService.listProductAttributeValues({
    product_option_value_id: optionValues.map((value) => value.id),
  })
  const rankByOptionValue = new Map<string, number>()
  const attributeUpdates: { id: string; rank: number }[] = []
  for (const group of groupBy(
    attributeValues,
    (value) => value.attribute_id
  ).values()) {
    const ranked =
      new Set(group.map((value) => value.rank)).size === group.length
    const sorted = [...group].sort((a, b) =>
      ranked
        ? a.rank - b.rank
        : compareRankedNames({ ...a, rank: null }, { ...b, rank: null })
    )
    sorted.forEach((value, index) => {
      const rank = ranked ? value.rank : index
      if (rank !== value.rank) {
        attributeUpdates.push({ id: value.id, rank })
      }
      if (value.product_option_value_id) {
        rankByOptionValue.set(value.product_option_value_id, rank)
      }
    })
  }
  if (attributeUpdates.length) {
    await attributeService.updateProductAttributeValues(attributeUpdates)
  }

  const optionUpdates: { id: string; rank: number }[] = []
  for (const group of groupBy(
    optionValues,
    (value) => value.option_id
  ).values()) {
    const unranked = group.some((value) => typeof value.rank !== "number")
    if (group.length < 2 || !unranked) continue

    group
      .map((value) => ({
        id: value.id,
        name: value.value,
        rank: value.rank ?? rankByOptionValue.get(value.id),
      }))
      .sort(compareRankedNames)
      .forEach((value, index) => {
        optionUpdates.push({ id: value.id, rank: value.rank ?? index })
      })
  }
  await optionUpdates.reduce<Promise<void>>(async (previous, { id, rank }) => {
    await previous
    const update: OptionValueUpdate = { rank }
    await productService.updateProductOptionValues(id, update)
  }, Promise.resolve())

  logger.info(
    `Option value ranks: ${optionUpdates.length} option values, ${attributeUpdates.length} attribute values`
  )
}
