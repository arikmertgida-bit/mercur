import { compareRankedNames } from "../../utils/option-value-order"

type OptionValueLike = {
  id?: string | null
  value?: string | null
  rank?: number | null
}

type OptionLike = {
  id?: string | null
  values?: (OptionValueLike | null)[] | null
}

type VariantOptionLike = { option_id?: string | null }

type VariantLike = {
  id?: string | null
  variant_rank?: number | null
  options?: (VariantOptionLike | null)[] | null
}

export type SortableProduct = {
  options?: (OptionLike | null)[] | null
  variants?: (VariantLike | null)[] | null
}

const compareOptionValues = (
  a: OptionValueLike | null,
  b: OptionValueLike | null
): number =>
  compareRankedNames(
    { id: a?.id, name: a?.value ?? "", rank: a?.rank },
    { id: b?.id, name: b?.value ?? "", rank: b?.rank }
  )

const compareVariants = (
  a: VariantLike | null,
  b: VariantLike | null
): number => {
  const byRank = (a?.variant_rank ?? 0) - (b?.variant_rank ?? 0)
  if (byRank !== 0) return byRank
  const idA = a?.id ?? ""
  const idB = b?.id ?? ""
  return idA < idB ? -1 : idA > idB ? 1 : 0
}

/**
 * Puts the option values, the variants and — when the axis order is given —
 * the options of each product in their stored order. Medusa returns these
 * relations unordered.
 *
 * @param optionPositions - position of each product option id, per product.
 */
export function sortProductOptions(
  products: SortableProduct[],
  optionPositions?: (product: SortableProduct) => Map<string, number>
): void {
  for (const product of products) {
    if (!product) continue

    for (const option of product.options ?? []) {
      option?.values?.sort(compareOptionValues)
    }

    const positions = optionPositions?.(product)
    if (positions?.size) {
      const positionOf = (id: string | null | undefined): number =>
        positions.get(id ?? "") ?? Number.MAX_SAFE_INTEGER
      product.options?.sort((a, b) => positionOf(a?.id) - positionOf(b?.id))
      for (const variant of product.variants ?? []) {
        variant?.options?.sort(
          (a, b) => positionOf(a?.option_id) - positionOf(b?.option_id)
        )
      }
    }

    const variants = product.variants ?? []
    // A read that did not select the rank must not be reordered by guesswork.
    if (variants.every((variant) => typeof variant?.variant_rank === "number")) {
      variants.sort(compareVariants)
    }
  }
}
