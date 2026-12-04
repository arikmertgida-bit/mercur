import type { MeilisearchSort } from './meilisearch-types'

// Meilisearch's own default ranking rules, with one custom rule spliced in:
// operator-flagged "featured stores" (`seller_is_premium`, admin: Featured
// Store) win ties. Placement matters — it sits after `sort` so an explicit
// caller-requested sort (price/date, see `mapSort` below) always wins outright,
// but before `exactness` so premium sellers still surface as a tiebreaker on
// default/browsing listings where no explicit sort or search query narrows
// the result set. This is a ranking nudge only — premium status is never a
// hard filter, non-premium products are always fully discoverable.
// The storefront sends no sort until the shopper picks one, so the default
// order is relevance → featured store → newest (user decision 2026-12-04).
// `created_at` is an ISO string; Meilisearch orders strings lexicographically,
// which is chronological for ISO timestamps.
export const PREMIUM_SELLER_RANKING_RULE = 'seller_is_premium:desc'
export const RANKING_RULES = [
  'words',
  'typo',
  'proximity',
  'attribute',
  'sort',
  PREMIUM_SELLER_RANKING_RULE,
  'exactness',
  'created_at:desc',
]

// The shopper's sort choices; no choice sends no Meilisearch sort.
export function mapSort(sort: MeilisearchSort | undefined): string[] | undefined {
  switch (sort) {
    case 'price_asc':
      return ['default_price_amount:asc']
    case 'price_desc':
      return ['default_price_amount:desc']
    case 'created_at':
      return ['created_at:desc']
    case 'created_at_asc':
      return ['created_at:asc']
    default:
      return undefined
  }
}
