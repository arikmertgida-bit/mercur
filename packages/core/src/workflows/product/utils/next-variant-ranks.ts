type VariantRow = {
  product_id?: string | null
  variant_rank?: number | null
}

/**
 * Ranks for variants added to existing products: the one asked for, otherwise
 * the next one after the product's last variant (Medusa would store 0 and list
 * the new variant among the first ones).
 */
export const withNextVariantRanks = <TVariant extends VariantRow>(
  added: TVariant[],
  existing: VariantRow[]
): (TVariant & { variant_rank: number })[] => {
  const lastRanks = new Map<string, number>()
  const remember = (row: VariantRow, rank: number) => {
    const key = row.product_id ?? ""
    lastRanks.set(key, Math.max(lastRanks.get(key) ?? -1, rank))
  }
  for (const row of existing) {
    remember(row, row.variant_rank ?? 0)
  }

  return added.map((variant) => {
    const variant_rank =
      variant.variant_rank ?? (lastRanks.get(variant.product_id ?? "") ?? -1) + 1
    remember(variant, variant_rank)
    return { ...variant, variant_rank }
  })
}

/**
 * Unique ranks for the variants a product is created with, in the order their
 * given rank asks for. Two variants must never share a rank: their initial
 * stock is matched by it.
 */
export const withUniqueVariantRanks = <
  TVariant extends { variant_rank?: number | null },
>(
  variants: TVariant[]
): (TVariant & { variant_rank: number })[] =>
  variants
    .map((variant, index) => ({ variant, index }))
    .sort(
      (a, b) =>
        (a.variant.variant_rank ?? a.index) -
          (b.variant.variant_rank ?? b.index) || a.index - b.index
    )
    .map(({ variant }, variant_rank) => ({ ...variant, variant_rank }))
