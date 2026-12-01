const NUMBER_PATTERN = /^\d+(?:[.,]\d+)?$/
const MULTIPLE_SIZE_PATTERN = /^(\d+)(XS|XL)$/
const REPEATED_SIZE_PATTERN = /^(X+)(S|L)$/

const MEDIUM_SIZE = 0
const SMALL_SIZE = -1
const LARGE_SIZE = 1

const toNumber = (name: string): number | undefined =>
  NUMBER_PATTERN.test(name) ? Number(name.replace(",", ".")) : undefined

/** `S` = -1, `M` = 0, `L` = 1; every `X` (or the `3` of `3XL`) moves one further out. */
const toSize = (name: string): number | undefined => {
  const size = name.toUpperCase()
  if (size === "S") return SMALL_SIZE
  if (size === "M") return MEDIUM_SIZE
  if (size === "L") return LARGE_SIZE

  const multiple = MULTIPLE_SIZE_PATTERN.exec(size)
  if (multiple) {
    const count = Number(multiple[1])
    return multiple[2] === "XS" ? SMALL_SIZE - count : LARGE_SIZE + count
  }
  const repeated = REPEATED_SIZE_PATTERN.exec(size)
  if (repeated) {
    const count = repeated[1].length
    return repeated[2] === "S" ? SMALL_SIZE - count : LARGE_SIZE + count
  }
  return undefined
}

/**
 * The fallback order of option values that were stored without a rank:
 * numbers by value, then the clothing size scale. Any other name compares
 * equal, so its current order is kept.
 */
export const compareOptionValueNames = (a: string, b: string): number => {
  const nameA = a.trim()
  const nameB = b.trim()

  const numberA = toNumber(nameA)
  const numberB = toNumber(nameB)
  if (numberA !== undefined && numberB !== undefined) return numberA - numberB
  if (numberA !== undefined) return -1
  if (numberB !== undefined) return 1

  const sizeA = toSize(nameA)
  const sizeB = toSize(nameB)
  if (sizeA !== undefined && sizeB !== undefined) return sizeA - sizeB
  if (sizeA !== undefined) return -1
  if (sizeB !== undefined) return 1

  return 0
}

export type RankedName = {
  id?: string | null
  name: string
  rank?: number | null
}

/**
 * Ranked values first, by rank; equal or missing ranks fall back to the name
 * scale and finally to the id, so the order is the same on every read.
 */
export const compareRankedNames = (a: RankedName, b: RankedName): number => {
  const rankA = a.rank ?? Number.MAX_SAFE_INTEGER
  const rankB = b.rank ?? Number.MAX_SAFE_INTEGER
  if (rankA !== rankB) return rankA - rankB

  const byName = compareOptionValueNames(a.name, b.name)
  if (byName !== 0) return byName

  const idA = a.id ?? ""
  const idB = b.id ?? ""
  return idA < idB ? -1 : idA > idB ? 1 : 0
}
