import { AdminCreateProduct } from "@medusajs/framework/types"

const toText = <TValue extends string | null | undefined>(
  value: TValue
): TValue | string => (typeof value === "number" ? String(value) : value)

/**
 * The CSV parser turns a cell that looks like a number into one, so a shoe
 * size used as the variant title ("41") arrived as a number and failed
 * validation.
 */
export const normalizeImportText = (
  products: AdminCreateProduct[]
): AdminCreateProduct[] =>
  products.map((product) => ({
    ...product,
    title: toText(product.title),
    subtitle: toText(product.subtitle),
    description: toText(product.description),
    handle: toText(product.handle),
    material: toText(product.material),
    hs_code: toText(product.hs_code),
    mid_code: toText(product.mid_code),
    variants: product.variants?.map((variant) => ({
      ...variant,
      title: toText(variant.title),
      material: toText(variant.material),
    })),
  }))
