import type {
  FacetHit,
  Index,
  Meilisearch as MeilisearchClient,
  Task,
} from 'meilisearch' with { 'resolution-mode': 'import' }
import { z } from 'zod'

import {
  COLOR_ATTRIBUTE_HANDLES,
  CONDITION_ATTRIBUTE_HANDLES,
  decodeFacetToken,
  encodeFacetToken,
  escapeMeiliFilterValue,
  MeilisearchIndexedDoc,
  MeilisearchProviderFilters,
  meiliValueList,
  SIZE_ATTRIBUTE_HANDLES,
} from './meilisearch-types'
import { mapSort, RANKING_RULES } from './ranking'
import { STEP, StepOutcome, walkPages } from '@mercurjs/core/utils/sequential'
import { EMBEDDING_DIMENSIONS, IMAGE_EMBEDDER } from '../visual-search/constants'
import {
  IndexableSearchDoc,
  SearchDoc,
  SearchFacetAttribute,
  SearchFacetValue,
  SearchFacets,
  SearchQueryBase,
  SearchResults,
} from './types'

const PRODUCT_INDEX = 'products'

const SEARCHABLE_ATTRIBUTES = ['title', 'description', 'handle', 'sku', 'seller_handle']

const FILTERABLE_ATTRIBUTES = [
  'type',
  'in_stock',
  'seller_handle',
  'seller_status',
  'seller_closed_from_ts',
  'seller_closed_to_ts',
  'collection_id',
  'collection_facet',
  'category_ids',
  'category_facets',
  'type_id',
  'type_facet',
  'tag_ids',
  'attribute_tokens',
  'attribute_facets',
  'default_price_amount',
  'size_values',
  'color_values',
  'condition_values',
  'promotion_types',
  'campaign_ids',
  'upcoming_campaign_ids',
]

const SORTABLE_ATTRIBUTES = ['default_price_amount', 'created_at']

// The sidebar facet groups that support independent multi-select toggling.
// Each one is computed disjunctively (see `buildFilterParts` below) so
// selecting a value in one group never removes options from another group's
// list — only their live counts change.
const DISJUNCTIVE_FACET_KEYS = [
  'size_values',
  'color_values',
  'condition_values',
  'promotion_types',
  'collection_facet',
  'type_facet',
] as const

type DisjunctiveFacetKey = (typeof DISJUNCTIVE_FACET_KEYS)[number]

// Meilisearch's default pagination.maxTotalHits is 1000 — offset+limit beyond
// that is rejected/truncated, which silently breaks deep pagination on large
// categories. Raised to support the project's stated multi-million product
// scale. Raising this further increases the cost of exhaustive hit counting —
// monitor Meilisearch resource usage before increasing beyond this value.
const MAX_TOTAL_HITS = 1_000_000

// Product-image vectors come from our own model (kayi_visual_search), so
// Meilisearch never embeds anything itself. With a userProvided embedder every
// written document must carry `_vectors.image` (null when it has none):
// v1.46 fails the whole batch otherwise — see enrichSearchDoc.
export const PRODUCT_INDEX_EMBEDDERS = {
  [IMAGE_EMBEDDER]: { source: 'userProvided' as const, dimensions: EMBEDDING_DIMENSIONS },
}

const ImageSearchHitsSchema = z.array(
  z.object({ id: z.string().min(1), _rankingScore: z.number().min(0).max(1) })
)

export type ImageSearchHit = { id: string; score: number }

const TASK_TIMEOUT_MS = 120_000
const EMBEDDER_BACKFILL_PAGE = 1000
const COVERAGE_PAGE = 1000

// Documents that currently show a promotion, a running campaign or an
// upcoming one. EXISTS first: IS NOT EMPTY also matches a missing field.
const COVERED_DOCS_FILTER = ['promotion_types', 'campaign_ids', 'upcoming_campaign_ids']
  .map((field) => `(${field} EXISTS AND ${field} IS NOT EMPTY)`)
  .join(' OR ')

const CoveredDocSchema = z.object({
  id: z.string(),
  seller_id: z.string().nullish(),
  promotion_types: z.array(z.string()).nullish(),
  campaign_ids: z.array(z.string()).nullish(),
  upcoming_campaign_ids: z.array(z.string()).nullish(),
})

// What the index shows for one product right now — the promotion sync job
// compares this, not a remembered earlier run, with what is live.
export type IndexedPromotionCoverage = {
  id: string
  sellerId: string | null
  kinds: string[]
  campaigns: string[]
  upcoming: string[]
}

export function assertTaskSucceeded(task: Pick<Task, 'status' | 'error' | 'uid'>, action: string): void {
  if (task.status !== 'succeeded') {
    throw new Error(
      `[search] Meilisearch task ${task.uid} could not ${action}: ${task.status}${
        task.error ? ` — ${task.error.code}: ${task.error.message}` : ''
      }`
    )
  }
}

export function enrichSearchDoc(indexable: IndexableSearchDoc): MeilisearchIndexedDoc {
  const { image_vectors: imageVectors, ...doc } = indexable
  const prices = doc.prices ?? {}
  // Single-default-region simplification: this deployment currently runs one
  // active region/currency, so the first indexed price is the default price.
  // A genuinely multi-region marketplace would need per-region sortable
  // fields declared ahead of time — revisit if/when that becomes real.
  const defaultPrice = Object.values(prices)[0]
  const categoryIds = doc.category_ids ?? []
  const categoryLabels = doc.categories ?? []
  const attributes = doc.attributes ?? []

  const valuesForHandles = (handles: Set<string>): string[] =>
    attributes
      .filter((attribute) => handles.has(attribute.handle.toLowerCase()))
      .flatMap((attribute) => attribute.values.map((value) => value.name))

  return {
    ...doc,
    default_price_amount: defaultPrice?.calculated_amount ?? null,
    // Label first, id second — Meilisearch's facet-search (`facetQuery`,
    // used by searchFacetValues for the sidebar's Collection/Type search
    // box) matches on a PREFIX of the whole facet value, not a substring
    // anywhere within it. An id-first token would put an opaque, unrelated
    // prefix ("pcol_01…") in front of every label, so a query for the
    // label's own text would never match. category_facets/attribute_facets
    // keep the id-first convention (`decodeFacetToken` still destructures
    // them as [id, ...]) since nothing does a facetQuery search on those
    // today — this order only applies to the two fields that do.
    collection_facet: doc.collection_id
      ? encodeFacetToken(doc.collection ?? doc.collection_id, doc.collection_id)
      : undefined,
    type_facet: doc.type_id
      ? encodeFacetToken(doc.type_title ?? doc.type_id, doc.type_id)
      : undefined,
    category_facets: categoryIds.map((id, index) =>
      encodeFacetToken(id, categoryLabels[index] ?? id)
    ),
    attribute_facets: attributes.flatMap((attribute) =>
      attribute.values.map((value) =>
        encodeFacetToken(attribute.handle, attribute.name, value.id, value.name)
      )
    ),
    size_values: valuesForHandles(SIZE_ATTRIBUTE_HANDLES),
    color_values: valuesForHandles(COLOR_ATTRIBUTE_HANDLES),
    condition_values: valuesForHandles(CONDITION_ATTRIBUTE_HANDLES),
    _vectors: { [IMAGE_EMBEDDER]: imageVectors },
  }
}

class MeilisearchProductIndex {
  private readonly client_: MeilisearchClient
  private readonly productIndex_: Index<MeilisearchIndexedDoc>
  private settingsPromise_: Promise<void> | null = null

  private constructor(client: MeilisearchClient) {
    this.client_ = client
    this.productIndex_ = this.client_.index<MeilisearchIndexedDoc>(PRODUCT_INDEX)
  }

  // `meilisearch` ships pure ESM (>=0.5x) while apps/api is a CommonJS
  // package — a static `import` at the top of the file would fail to
  // compile. A dynamic import is the supported way to consume an ESM-only
  // dependency from CJS.
  static async create(host: string, apiKey: string): Promise<MeilisearchProductIndex> {
    const { Meilisearch } = await import('meilisearch')
    return new MeilisearchProductIndex(new Meilisearch({ host, apiKey }))
  }

  // Memoized per process; a failure clears it so the next call retries.
  private ensureSettings(): Promise<void> {
    if (!this.settingsPromise_) {
      this.settingsPromise_ = this.applySettings().catch((error: Error) => {
        this.settingsPromise_ = null
        throw error
      })
    }
    return this.settingsPromise_
  }

  private async applySettings(): Promise<void> {
    // `updateSettings` only enqueues the change — Meilisearch applies it
    // asynchronously. Awaiting the promise alone resolves as soon as the
    // task is queued, not once it's live, so a search immediately after a
    // settings change (e.g. a newly added filterable attribute, right after
    // a fresh deploy) can 400 against attributes that technically exist but
    // aren't indexed yet. `waitTask()` blocks until Meilisearch actually
    // finishes applying it — and a failed task is a failure, not a success.
    assertTaskSucceeded(
      await this.productIndex_
        .updateSettings({
          searchableAttributes: SEARCHABLE_ATTRIBUTES,
          filterableAttributes: FILTERABLE_ATTRIBUTES,
          sortableAttributes: SORTABLE_ATTRIBUTES,
          rankingRules: RANKING_RULES,
          pagination: { maxTotalHits: MAX_TOTAL_HITS },
          // Bounds disjunctive-facet computation cost on a catalog with many
          // distinct collections/types (10k+ vendor scale) and surfaces the
          // most-stocked ones first — the standard "most popular filter value
          // first" convention, and a hard cap Meilisearch enforces regardless
          // (default 100) so this is an explicit, deliberate value rather than
          // an implicit one.
          faceting: {
            maxValuesPerFacet: 200,
            sortFacetValuesBy: { '*': 'count' },
          },
        })
        .waitTask({ timeout: TASK_TIMEOUT_MS }),
      'apply product index settings'
    )
    await this.ensureImageEmbedder()
  }

  // Adding a userProvided embedder to an index that already holds documents
  // without `_vectors.image` fails the whole settings task (v1.46: "no vectors
  // provided for document …"). Those documents are first marked as having no
  // vector (partial update, nothing else changes), then the embedder is added.
  private async ensureImageEmbedder(): Promise<void> {
    const wanted = PRODUCT_INDEX_EMBEDDERS[IMAGE_EMBEDDER]
    const current = (await this.productIndex_.getEmbedders())?.[IMAGE_EMBEDDER]
    if (
      current &&
      current.source === wanted.source &&
      'dimensions' in current &&
      current.dimensions === wanted.dimensions
    ) {
      return
    }

    await walkPages(
      EMBEDDER_BACKFILL_PAGE,
      async (offset) =>
        (await this.productIndex_.getDocuments({ fields: ['id'], limit: EMBEDDER_BACKFILL_PAGE, offset }))
          .results,
      async (docs): Promise<StepOutcome> => {
        assertTaskSucceeded(
          await this.productIndex_
            .updateDocuments(docs.map((doc) => ({ id: doc.id, _vectors: { [IMAGE_EMBEDDER]: null } })))
            .waitTask({ timeout: TASK_TIMEOUT_MS }),
          'mark documents without image vectors'
        )
        return STEP.continue
      }
    )

    assertTaskSucceeded(
      await this.productIndex_
        .updateSettings({ embedders: PRODUCT_INDEX_EMBEDDERS })
        .waitTask({ timeout: TASK_TIMEOUT_MS }),
      'add the image embedder'
    )
  }

  async index(docs: IndexableSearchDoc[]): Promise<void> {
    if (!docs.length) {
      return
    }
    await this.ensureSettings()
    const enriched = docs.map(enrichSearchDoc)
    // Waited for: a rejected batch (e.g. a malformed vector) must surface in
    // the caller's log instead of leaving the index silently stale.
    assertTaskSucceeded(
      await this.productIndex_
        .addDocuments(enriched, { primaryKey: 'id' })
        .waitTask({ timeout: TASK_TIMEOUT_MS }),
      `index ${enriched.length} product document(s)`
    )
  }

  async listPromotionCoverage(): Promise<IndexedPromotionCoverage[]> {
    await this.ensureSettings()
    const covered: IndexedPromotionCoverage[] = []
    await walkPages(
      COVERAGE_PAGE,
      async (offset) =>
        (
          await this.productIndex_.getDocuments({
            filter: COVERED_DOCS_FILTER,
            fields: ['id', 'seller_id', 'promotion_types', 'campaign_ids', 'upcoming_campaign_ids'],
            limit: COVERAGE_PAGE,
            offset,
          })
        ).results,
      async (docs): Promise<StepOutcome> => {
        for (const doc of z.array(CoveredDocSchema).parse(docs)) {
          covered.push({
            id: doc.id,
            sellerId: doc.seller_id ?? null,
            kinds: doc.promotion_types ?? [],
            campaigns: doc.campaign_ids ?? [],
            upcoming: doc.upcoming_campaign_ids ?? [],
          })
        }
        return STEP.continue
      }
    )
    return covered
  }

  async remove(ids: string[]): Promise<void> {
    if (!ids.length) {
      return
    }
    assertTaskSucceeded(
      await this.productIndex_.deleteDocuments(ids).waitTask({ timeout: TASK_TIMEOUT_MS }),
      `remove ${ids.length} product document(s)`
    )
  }

  // seller_status is always constrained to "open" and in_stock to "true"
  // server-side — suspended sellers' products and out-of-stock products
  // must never be discoverable, regardless of what filters the caller
  // sends. The closure-window clause re-derives "now" on every request (see
  // `NEVER_CLOSED_TS` in build-docs.ts) so a seller's scheduled izin
  // starting or ending takes effect immediately, with no reindex — a
  // product stays hidden only while `seller_closed_from_ts` has already
  // passed and `seller_closed_to_ts` hasn't (or never will, for an
  // open-ended closure).
  //
  // `exclude`, when set, omits that one disjunctive facet's own filter
  // clause — this is what makes faceting disjunctive: a facet-value query
  // for "color" is scored against every active filter (size, price,
  // category, ...) EXCEPT its own color selection, so picking "Red" never
  // makes "Blue" disappear from the list, it only updates its live count.
  private buildFilterParts(
    filters: MeilisearchProviderFilters,
    exclude?: DisjunctiveFacetKey
  ): string[] {
    const now = Date.now()
    const filterParts: string[] = [
      'seller_status = "open"',
      'in_stock = true',
      `(seller_closed_from_ts > ${now} OR seller_closed_to_ts < ${now})`,
    ]

    if (filters.type) {
      filterParts.push(`type = "${escapeMeiliFilterValue(filters.type)}"`)
    }
    if (filters.seller_handle) {
      filterParts.push(`seller_handle = "${escapeMeiliFilterValue(filters.seller_handle)}"`)
    }
    if (exclude !== 'collection_facet' && filters.collection_ids?.length) {
      filterParts.push(`collection_id IN [${meiliValueList(filters.collection_ids)}]`)
    }
    if (filters.category_ids?.length) {
      filterParts.push(`category_ids IN [${meiliValueList(filters.category_ids)}]`)
    }
    if (exclude !== 'type_facet' && filters.type_ids?.length) {
      filterParts.push(`type_id IN [${meiliValueList(filters.type_ids)}]`)
    }
    if (filters.tag_ids?.length) {
      filterParts.push(`tag_ids IN [${meiliValueList(filters.tag_ids)}]`)
    }
    if (filters.attributes) {
      const tokens = Object.entries(filters.attributes).flatMap(([handle, valueIds]) =>
        valueIds.map((valueId) => `attr:${handle}:${valueId}`)
      )
      if (tokens.length) {
        filterParts.push(`attribute_tokens IN [${meiliValueList(tokens)}]`)
      }
    }
    if (filters.price_min !== undefined) {
      filterParts.push(`default_price_amount >= ${filters.price_min}`)
    }
    if (filters.price_max !== undefined) {
      filterParts.push(`default_price_amount <= ${filters.price_max}`)
    }
    if (exclude !== 'size_values' && filters.size_values?.length) {
      filterParts.push(`size_values IN [${meiliValueList(filters.size_values)}]`)
    }
    if (exclude !== 'color_values' && filters.color_values?.length) {
      filterParts.push(`color_values IN [${meiliValueList(filters.color_values)}]`)
    }
    if (exclude !== 'condition_values' && filters.condition_values?.length) {
      filterParts.push(`condition_values IN [${meiliValueList(filters.condition_values)}]`)
    }
    if (exclude !== 'promotion_types' && filters.promotion_types?.length) {
      filterParts.push(`promotion_types IN [${meiliValueList(filters.promotion_types)}]`)
    }
    if (filters.has_active_campaign) {
      filterParts.push('campaign_ids IS NOT EMPTY')
    }
    if (filters.has_upcoming_campaign) {
      // EXISTS first: Meilisearch's IS NOT EMPTY also matches documents that
      // lack the field entirely (indexed before it was introduced).
      filterParts.push('(upcoming_campaign_ids EXISTS AND upcoming_campaign_ids IS NOT EMPTY)')
    }

    return filterParts
  }

  async search(query: SearchQueryBase): Promise<SearchResults> {
    await this.ensureSettings()

    const filters = query.filters ?? {}
    const context = query.context ?? {}
    const q = query.q ?? ''

    const [result, ...disjunctiveFacetResults] = await Promise.all([
      this.productIndex_.search(q, {
        filter: this.buildFilterParts(filters).join(' AND '),
        limit: query.limit ?? 12,
        offset: query.offset ?? 0,
        sort: mapSort(filters.sort),
        facets: ['category_facets', 'attribute_facets'],
      }),
      ...DISJUNCTIVE_FACET_KEYS.map((facetName) =>
        this.productIndex_.searchForFacetValues({
          facetName,
          q,
          filter: this.buildFilterParts(filters, facetName).join(' AND '),
        })
      ),
    ])

    const [sizeFacet, colorFacet, conditionFacet, promotionFacet, collectionFacet, typeFacet] =
      disjunctiveFacetResults

    const regionId = context.region_id
    const hits: SearchDoc[] = result.hits.map((doc) => {
      const {
        default_price_amount: _defaultPriceAmount,
        collection_facet: _collectionFacet,
        type_facet: _typeFacet,
        category_facets: _categoryFacets,
        attribute_facets: _attributeFacets,
        size_values: _sizeValues,
        color_values: _colorValues,
        condition_values: _conditionValues,
        _vectors: _imageVectors,
        ...searchDoc
      } = doc
      const price = regionId ? searchDoc.prices?.[regionId] ?? null : null
      return { ...searchDoc, calculated_price: price }
    })


    return {
      hits,
      count: result.estimatedTotalHits ?? hits.length,
      facets: this.buildFacets(result.facetDistribution, {
        sizes: sizeFacet.facetHits,
        colors: colorFacet.facetHits,
        conditions: conditionFacet.facetHits,
        promotions: promotionFacet.facetHits,
        collections: collectionFacet.facetHits,
        types: typeFacet.facetHits,
      }),
    }
  }

  // Pure semantic search (empty q, semanticRatio 1) over the product image
  // vectors. The storefront visibility rules are the same buildFilterParts()
  // clauses as the text search, with no extra filter of its own; only the id
  // and score come back, never `_vectors`.
  async searchByImageVector(
    vector: number[],
    options: { limit: number; rankingScoreThreshold: number }
  ): Promise<ImageSearchHit[]> {
    await this.ensureSettings()
    const result = await this.productIndex_.search('', {
      vector,
      hybrid: { embedder: IMAGE_EMBEDDER, semanticRatio: 1 },
      filter: this.buildFilterParts({}).join(' AND '),
      limit: options.limit,
      rankingScoreThreshold: options.rankingScoreThreshold,
      showRankingScore: true,
      retrieveVectors: false,
      attributesToRetrieve: ['id'],
    })
    const parsed = ImageSearchHitsSchema.safeParse(result.hits)
    if (!parsed.success) {
      throw new Error(`[search] unexpected image search hits: ${parsed.error.message}`)
    }
    return parsed.data.map((hit) => ({ id: hit.id, score: hit._rankingScore }))
  }

  private buildFacets(
    facetDistribution: Record<string, Record<string, number>> | undefined,
    disjunctiveFacets: {
      sizes: FacetHit[]
      colors: FacetHit[]
      conditions: FacetHit[]
      promotions: FacetHit[]
      collections: FacetHit[]
      types: FacetHit[]
    }
  ): SearchFacets {
    const categoryDist = facetDistribution?.category_facets ?? {}
    const attributeDist = facetDistribution?.attribute_facets ?? {}

    const toFacetValue = (token: string, count: number): SearchFacetValue => {
      const [id, label] = decodeFacetToken(token)
      return { id: id ?? token, label: label ?? id ?? token, count }
    }

    const toPlainFacetValue = (hit: FacetHit): SearchFacetValue => ({
      id: hit.value,
      label: hit.value,
      count: hit.count,
    })

    // collection_facet/type_facet hits carry an encoded `label|id` token
    // (label first — see the comment in enrichSearchDoc) rather than a
    // human-readable value on their own, unlike size/color/condition/
    // promotion, which ARE their own label.
    const toDecodedFacetValue = (hit: FacetHit): SearchFacetValue => {
      const [label, id] = decodeFacetToken(hit.value)
      return { id: id ?? hit.value, label: label ?? id ?? hit.value, count: hit.count }
    }

    const categories = Object.entries(categoryDist).map(([token, count]) =>
      toFacetValue(token, count)
    )
    const sizes = disjunctiveFacets.sizes.map(toPlainFacetValue)
    const colors = disjunctiveFacets.colors.map(toPlainFacetValue)
    const conditions = disjunctiveFacets.conditions.map(toPlainFacetValue)
    const promotions = disjunctiveFacets.promotions.map(toPlainFacetValue)
    const collections = disjunctiveFacets.collections.map(toDecodedFacetValue)
    const types = disjunctiveFacets.types.map(toDecodedFacetValue)

    const byHandle = new Map<string, { label: string; values: SearchFacetValue[] }>()
    for (const [token, count] of Object.entries(attributeDist)) {
      const [handle, attributeName, valueId, valueName] = decodeFacetToken(token)
      if (!handle || !valueId) {
        continue
      }
      const group = byHandle.get(handle) ?? { label: attributeName ?? handle, values: [] }
      group.values.push({ id: valueId, label: valueName ?? valueId, count })
      byHandle.set(handle, group)
    }
    const attributes: SearchFacetAttribute[] = [...byHandle.entries()].map(
      ([handle, group]) => ({ handle, label: group.label, values: group.values })
    )

    return { collections, categories, attributes, sizes, colors, conditions, promotions, types }
  }

  // Live, debounced sidebar search-box support for the Collection/Type
  // facet lists: searches only the requested facet's own value text
  // (`facetQuery`) against the currently active context filters, without
  // re-running the full product search + hydration pipeline that
  // `search()` above does. Stays fast regardless of total product count —
  // Meilisearch resolves this the same way it resolves every other facet
  // query, purely off the index.
  async searchFacetValues(
    facetKey: Extract<DisjunctiveFacetKey, 'collection_facet' | 'type_facet'>,
    filters: MeilisearchProviderFilters,
    facetQuery?: string
  ): Promise<SearchFacetValue[]> {
    await this.ensureSettings()
    const result = await this.productIndex_.searchForFacetValues({
      facetName: facetKey,
      facetQuery: facetQuery || undefined,
      filter: this.buildFilterParts(filters, facetKey).join(' AND '),
    })
    return result.facetHits.map((hit) => {
      const [label, id] = decodeFacetToken(hit.value)
      return { id: id ?? hit.value, label: label ?? id ?? hit.value, count: hit.count }
    })
  }
}

let singleton: Promise<MeilisearchProductIndex> | null = null

function getProductIndex(): Promise<MeilisearchProductIndex> {
  if (singleton) {
    return singleton
  }
  const host = process.env.MEILISEARCH_HOST
  const apiKey = process.env.MEILISEARCH_MASTER_KEY
  if (!host || !apiKey) {
    throw new Error(
      '[search] Missing required environment variable(s): MEILISEARCH_HOST, MEILISEARCH_MASTER_KEY'
    )
  }
  singleton = MeilisearchProductIndex.create(host, apiKey)
  return singleton
}

export async function indexDocs(docs: IndexableSearchDoc[]): Promise<void> {
  return (await getProductIndex()).index(docs)
}

export async function listIndexedPromotionCoverage(): Promise<IndexedPromotionCoverage[]> {
  return (await getProductIndex()).listPromotionCoverage()
}

export async function removeDocs(ids: string[]): Promise<void> {
  return (await getProductIndex()).remove(ids)
}

export async function searchProducts(query: SearchQueryBase): Promise<SearchResults> {
  return (await getProductIndex()).search(query)
}

export async function searchProductsByImageVector(
  vector: number[],
  options: { limit: number; rankingScoreThreshold: number }
): Promise<ImageSearchHit[]> {
  return (await getProductIndex()).searchByImageVector(vector, options)
}

// Powers the sidebar Collection/Type search box: a lightweight, context-aware
// facet-value search that never re-runs the full product query.
export async function searchCatalogFacetValues(
  facet: 'collection' | 'type',
  filters: MeilisearchProviderFilters,
  facetQuery?: string
): Promise<SearchFacetValue[]> {
  const facetKey = facet === 'collection' ? 'collection_facet' : 'type_facet'
  return (await getProductIndex()).searchFacetValues(facetKey, filters, facetQuery)
}
