type VariantOptions = { options?: Record<string, string> | null }

/**
 * Medusa reads an empty option map as a relation and fails with it; a variant
 * without option values carries no map at all.
 */
export const withoutEmptyOptions = <TVariant extends VariantOptions>(
  variant: TVariant
): Omit<TVariant, "options"> & { options?: Record<string, string> } => {
  const { options, ...rest } = variant
  return options && Object.keys(options).length ? { ...rest, options } : rest
}
