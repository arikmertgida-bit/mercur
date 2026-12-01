import type { Query } from '@medusajs/framework'
import { AttributeType } from '@mercurjs/types'
import { compareRankedNames } from '@mercurjs/core/utils/option-value-order'
import { z } from 'zod'

import { parseRows } from './graph-schemas'
import {
  COLOR_ATTRIBUTE_HANDLES,
  CONDITION_ATTRIBUTE_HANDLES,
  SIZE_ATTRIBUTE_HANDLES,
} from './search/meilisearch-types'
import type { SearchFacetValue, SearchFacets } from './search/types'

const FacetAttributeRowSchema = z.object({
  handle: z.string(),
  values: z
    .array(z.object({ name: z.string(), rank: z.number() }))
    .nullish(),
})

/**
 * The labels of the size, color and condition facets in the order the admin
 * gave the catalog attribute's values. A JSON object cannot carry it: integer
 * keys always come first.
 */
export async function loadFacetOrder(
  query: Query,
  facets: SearchFacets | undefined
): Promise<Record<string, string[]>> {
  const groups: [string, Set<string>, SearchFacetValue[]][] = [
    ['variants.size', SIZE_ATTRIBUTE_HANDLES, facets?.sizes ?? []],
    ['variants.color', COLOR_ATTRIBUTE_HANDLES, facets?.colors ?? []],
    ['variants.condition', CONDITION_ATTRIBUTE_HANDLES, facets?.conditions ?? []],
  ]
  const shown = groups.filter(([, , values]) => values.length > 1)
  if (!shown.length) {
    return {}
  }

  const { data } = await query.graph({
    entity: 'product_attribute',
    fields: ['handle', 'values.name', 'values.rank'],
    filters: {
      handle: shown.flatMap(([, handles]) => [...handles]),
      type: [AttributeType.SINGLE_SELECT, AttributeType.MULTI_SELECT],
      product_id: null,
    },
  })
  const attributes = parseRows(FacetAttributeRowSchema, data)

  return Object.fromEntries(
    shown.map(([key, handles, values]) => {
      const ranks = new Map(
        attributes
          .filter((attribute) => handles.has(attribute.handle))
          .flatMap((attribute) =>
            (attribute.values ?? []).map((value) => [value.name, value.rank] as const)
          )
      )
      const labels = values
        .map(({ label }) => ({ id: label, name: label, rank: ranks.get(label) }))
        .sort(compareRankedNames)
        .map(({ name }) => name)
      return [key, labels]
    })
  )
}

// Maps the generic SearchFacets shape onto the flat, hardcoded keys the
// storefront's sidebar (`useMeiliRefinementList`) already reads.
export function toFacetDistribution(
  facets: SearchFacets | undefined
): Record<string, Record<string, number>> {
  if (!facets) {
    return {}
  }

  const distribution: Record<string, Record<string, number>> = {}

  if (facets.sizes?.length) {
    distribution['variants.size'] = Object.fromEntries(
      facets.sizes.map((facet) => [facet.label, facet.count])
    )
  }
  if (facets.colors?.length) {
    distribution['variants.color'] = Object.fromEntries(
      facets.colors.map((facet) => [facet.label, facet.count])
    )
  }
  if (facets.conditions?.length) {
    distribution['variants.condition'] = Object.fromEntries(
      facets.conditions.map((facet) => [facet.label, facet.count])
    )
  }
  if (facets.promotions?.length) {
    distribution['promotion_type'] = Object.fromEntries(
      facets.promotions.map((facet) => [facet.label, facet.count])
    )
  }

  return distribution
}
