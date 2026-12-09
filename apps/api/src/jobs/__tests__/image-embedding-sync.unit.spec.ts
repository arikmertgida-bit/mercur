import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { EmbeddingSyncResult, syncProductImageEmbeddings } from "../../lib/image-embedding/sync"
import { reindexProductsById } from "../../lib/search/sync"
import { VisualSearchUnavailableError } from "../../lib/visual-search/client"
import { IMAGE_EMBEDDING_MODULE } from "../../modules/image-embedding"
import imageEmbeddingSyncJob, { PASS_PAGES_PER_RUN, PRODUCT_PAGE } from "../image-embedding-sync"

jest.mock("../../lib/image-embedding/sync", () => ({
  syncProductImageEmbeddings: jest.fn(),
}))
jest.mock("../../lib/search/sync", () => ({
  reindexProductsById: jest.fn(),
}))

const modelVersion = jest.fn<Promise<string>, []>()
jest.mock("../../lib/visual-search/client", () => {
  const actual = jest.requireActual<typeof import("../../lib/visual-search/client")>(
    "../../lib/visual-search/client"
  )
  return { ...actual, getVisualSearchClient: () => ({ modelVersion }) }
})

const MODEL = "siglip2@test"

type PassRow = {
  id: string
  model_version: string
  phase: "products" | "sweep"
  cursor: string | null
  completed_at: Date | null
}

type PendingRow = {
  id: string
  product_id: string
  reason: string
  marks: number
  attempts: number
}

type State = {
  products: string[]
  published: Set<string>
  embeddings: { id: string; product_id: string }[]
  passes: PassRow[]
  pending: PendingRow[]
}

type GraphArgs = {
  entity: string
  fields: string[]
  filters?: { id?: string[] | { $gt: string }; status?: string }
  pagination?: { skip?: number; take?: number; order?: Record<string, string> }
}

const ids = (count: number, prefix = "prod"): string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}_${String(index).padStart(5, "0")}`)

const emptyResult = (): EmbeddingSyncResult => ({
  changedProductIds: [],
  incompleteProductIds: [],
  embedded: 0,
  skipped: 0,
  deleted: 0,
  remaining: 0,
  unavailable: null,
})

const buildContainer = (state: State) => {
  const graphCalls: GraphArgs[] = []
  const graph = jest.fn(async (args: GraphArgs) => {
    graphCalls.push(args)
    const filter = args.filters?.id
    const matching = state.products
      .filter((id) => args.filters?.status === undefined || state.published.has(id))
      .filter((id) => (Array.isArray(filter) ? filter.includes(id) : filter ? id > filter.$gt : true))
    return { data: matching.slice(0, args.pagination?.take ?? matching.length).map((id) => ({ id })) }
  })

  const service = {
    listImageEmbeddingPasses: jest.fn(
      async (filters: { model_version?: string | { $ne: string } }) =>
        state.passes
          .filter((pass) =>
            typeof filters.model_version === "string"
              ? pass.model_version === filters.model_version
              : filters.model_version
                ? pass.model_version !== filters.model_version.$ne
                : true
          )
          .map((pass) => ({ ...pass }))
    ),
    createImageEmbeddingPasses: jest.fn(async (data: Omit<PassRow, "id">) => {
      const row = { id: `pass_${state.passes.length + 1}`, ...data }
      state.passes.push(row)
      return { ...row }
    }),
    updateImageEmbeddingPasses: jest.fn(async (data: Partial<PassRow> & { id: string }) => {
      state.passes = state.passes.map((pass) => (pass.id === data.id ? { ...pass, ...data } : pass))
      return state.passes.find((pass) => pass.id === data.id)
    }),
    deleteImageEmbeddingPasses: jest.fn(async (passIds: string[]) => {
      state.passes = state.passes.filter((pass) => !passIds.includes(pass.id))
    }),
    listImageEmbeddingPendings: jest.fn(
      async (filters: { product_id?: string[] }, config: { take?: number } = {}) =>
        state.pending
          .filter((row) => !filters.product_id || filters.product_id.includes(row.product_id))
          .slice(0, config.take ?? state.pending.length)
          .map((row) => ({ ...row }))
    ),
    createImageEmbeddingPendings: jest.fn(async (rows: { product_id: string; reason: string }[]) => {
      rows.forEach((row) =>
        state.pending.push({ id: `pend_${row.product_id}`, marks: 0, attempts: 0, ...row })
      )
    }),
    updateImageEmbeddingPendings: jest.fn(async (rows: (Partial<PendingRow> & { id: string })[]) => {
      state.pending = state.pending.map((row) => {
        const update = rows.find((candidate) => candidate.id === row.id)
        return update ? { ...row, ...update } : row
      })
    }),
    deleteImageEmbeddingPendings: jest.fn(async (selectors: { id: string; marks: number }[]) => {
      state.pending = state.pending.filter(
        (row) => !selectors.some((selector) => selector.id === row.id && selector.marks === row.marks)
      )
    }),
    listImageEmbeddings: jest.fn(
      async (filters: { id?: { $gt: string } }, config: { take?: number; skip?: number } = {}) => {
        const after = filters.id?.$gt
        const rows = state.embeddings.filter((row) => after === undefined || row.id > after)
        return rows.slice(config.skip ?? 0).slice(0, config.take ?? rows.length)
      }
    ),
  }
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { graph },
    [IMAGE_EMBEDDING_MODULE]: service,
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, graphCalls, service, logger }
}

const baseState = (overrides: Partial<State> = {}): State => ({
  products: [],
  published: new Set<string>(),
  embeddings: [],
  passes: [],
  pending: [],
  ...overrides,
})

const syncMock = jest.mocked(syncProductImageEmbeddings)

beforeEach(() => {
  syncMock.mockReset()
  syncMock.mockImplementation(async () => emptyResult())
  jest.mocked(reindexProductsById).mockReset()
  modelVersion.mockReset()
  modelVersion.mockResolvedValue(MODEL)
})

describe("image-embedding-sync job", () => {
  it("queries no product at all once the pass for the live model is complete (steady state)", async () => {
    const catalogue = ids(PRODUCT_PAGE * 3)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      passes: [{ id: "pass_1", model_version: MODEL, phase: "sweep", cursor: null, completed_at: new Date() }],
    })
    const { container, graphCalls, service, logger } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(graphCalls).toHaveLength(0)
    expect(service.listImageEmbeddings).not.toHaveBeenCalled()
    expect(syncMock).not.toHaveBeenCalled()
    expect(modelVersion).toHaveBeenCalledTimes(1)
    // One summary line per run, also when there was nothing to do.
    expect(logger.info).toHaveBeenCalledTimes(1)
    expect(String(logger.info.mock.calls[0][0])).toContain("pass complete")
  })

  it("continues an unfinished pass from its stored cursor, writes the cursor after every page and stops at the page limit", async () => {
    const catalogue = ids(PRODUCT_PAGE * (PASS_PAGES_PER_RUN + 3))
    const cursor = catalogue[PRODUCT_PAGE - 1]
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      passes: [{ id: "pass_1", model_version: MODEL, phase: "products", cursor, completed_at: null }],
    })
    const { container, graphCalls, service } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(graphCalls).toHaveLength(PASS_PAGES_PER_RUN)
    expect(graphCalls[0].filters?.id).toEqual({ $gt: cursor })
    graphCalls.forEach((call) => {
      expect(call.pagination?.skip ?? 0).toBe(0)
      expect(call.pagination?.order).toEqual({ id: "ASC" })
      expect(call.filters?.status).toBe("published")
    })
    expect(service.updateImageEmbeddingPasses).toHaveBeenCalledTimes(PASS_PAGES_PER_RUN)
    expect(state.passes[0]).toEqual(
      expect.objectContaining({
        phase: "products",
        cursor: catalogue[PRODUCT_PAGE * (PASS_PAGES_PER_RUN + 1) - 1],
        completed_at: null,
      })
    )
  })

  it("keeps the cursor on a page the image budget did not finish, so the next run reads it again", async () => {
    const catalogue = ids(PRODUCT_PAGE * 2)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      passes: [{ id: "pass_1", model_version: MODEL, phase: "products", cursor: null, completed_at: null }],
    })
    syncMock.mockImplementation(async () => ({ ...emptyResult(), embedded: 300, remaining: 5 }))
    const { container } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(state.passes[0].cursor).toBeNull()
  })

  it("starts a full pass once for a new model and drops the passes of older models", async () => {
    const catalogue = ids(3)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      embeddings: [{ id: "imgemb_1", product_id: catalogue[0] }],
      passes: [{ id: "pass_old", model_version: "old-model", phase: "sweep", cursor: null, completed_at: new Date() }],
    })
    const { container, logger } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(state.passes).toHaveLength(1)
    expect(state.passes[0]).toEqual(
      expect.objectContaining({ model_version: MODEL, phase: "sweep", completed_at: expect.any(Date) })
    )
    expect(logger.info.mock.calls.map(([line]) => String(line)).join("\n")).toContain("full pass started")
  })

  it("sweeps stored vectors page by page without a set of walked products: only non-published products are synced", async () => {
    const state = baseState({
      products: ["prod_live", "prod_draft"],
      published: new Set(["prod_live"]),
      embeddings: [
        { id: "imgemb_1", product_id: "prod_live" },
        { id: "imgemb_2", product_id: "prod_deleted" },
        { id: "imgemb_3", product_id: "prod_draft" },
      ],
      passes: [{ id: "pass_1", model_version: MODEL, phase: "sweep", cursor: null, completed_at: null }],
    })
    const { container, graphCalls, service } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    // No catalogue walk: the only product query asks about this page's ids.
    expect(graphCalls).toHaveLength(1)
    expect(graphCalls[0].filters?.id).toEqual(["prod_live", "prod_deleted", "prod_draft"])
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(syncMock).toHaveBeenCalledWith(container, ["prod_deleted", "prod_draft"], {
      imageBudget: 0,
      modelVersion: MODEL,
    })
    service.listImageEmbeddings.mock.calls.forEach(([, config]) => {
      expect(config?.skip ?? 0).toBe(0)
    })
    expect(state.passes[0].completed_at).toEqual(expect.any(Date))
  })

  it("asks the visual search service for the model version once per run and hands it to every sync", async () => {
    const catalogue = ids(PRODUCT_PAGE * 3)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      pending: [{ id: "pend_1", product_id: catalogue[0], reason: "embed_failed", marks: 0, attempts: 0 }],
      passes: [{ id: "pass_1", model_version: MODEL, phase: "products", cursor: null, completed_at: null }],
    })
    const { container } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(syncMock.mock.calls.length).toBeGreaterThan(2)
    expect(modelVersion).toHaveBeenCalledTimes(1)
    syncMock.mock.calls.forEach(([, , options]) => {
      expect(options?.modelVersion).toBe(MODEL)
    })
  })

  it("drains queued products first: finished ones leave the queue, unfinished ones stay and move to the back", async () => {
    const state = baseState({
      pending: [
        { id: "pend_a", product_id: "prod_a", reason: "embed_failed", marks: 0, attempts: 0 },
        { id: "pend_b", product_id: "prod_b", reason: "remove_failed", marks: 2, attempts: 1 },
      ],
      passes: [{ id: "pass_1", model_version: MODEL, phase: "sweep", cursor: null, completed_at: new Date() }],
    })
    syncMock.mockImplementation(async () => ({
      ...emptyResult(),
      embedded: 1,
      changedProductIds: ["prod_a"],
      incompleteProductIds: ["prod_b"],
    }))
    const { container, graphCalls } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(syncMock).toHaveBeenCalledWith(container, ["prod_a", "prod_b"], {
      imageBudget: 300,
      modelVersion: MODEL,
    })
    expect(jest.mocked(reindexProductsById)).toHaveBeenCalledWith(container, ["prod_a"])
    expect(state.pending).toEqual([expect.objectContaining({ id: "pend_b", attempts: 2, marks: 2 })])
    expect(graphCalls).toHaveLength(0)
  })

  it("leaves a queued product that was marked again while it was being synced", async () => {
    const state = baseState({
      pending: [{ id: "pend_a", product_id: "prod_a", reason: "embed_failed", marks: 0, attempts: 0 }],
      passes: [{ id: "pass_1", model_version: MODEL, phase: "sweep", cursor: null, completed_at: new Date() }],
    })
    syncMock.mockImplementation(async () => {
      // A subscriber failed for the same product meanwhile.
      state.pending = state.pending.map((row) => ({ ...row, marks: row.marks + 1 }))
      return emptyResult()
    })
    const { container } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(state.pending).toEqual([expect.objectContaining({ id: "pend_a", marks: 1 })])
  })

  it("does nothing and throws nothing while the visual search service is down", async () => {
    const catalogue = ids(5)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      pending: [{ id: "pend_a", product_id: "prod_a", reason: "embed_failed", marks: 0, attempts: 0 }],
    })
    modelVersion.mockRejectedValue(new VisualSearchUnavailableError("unreachable"))
    const { container, graphCalls, logger } = buildContainer(state)

    await expect(imageEmbeddingSyncJob(container)).resolves.toBeUndefined()

    expect(graphCalls).toHaveLength(0)
    expect(syncMock).not.toHaveBeenCalled()
    expect(state.pending).toHaveLength(1)
    expect(state.passes).toHaveLength(0)
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledTimes(1)
  })

  it("queues products of a pass page whose images could not be read, and still moves the cursor on", async () => {
    const catalogue = ids(3)
    const state = baseState({
      products: catalogue,
      published: new Set(catalogue),
      passes: [{ id: "pass_1", model_version: MODEL, phase: "products", cursor: null, completed_at: null }],
    })
    syncMock.mockImplementationOnce(async () => ({ ...emptyResult(), incompleteProductIds: [catalogue[1]] }))
    const { container } = buildContainer(state)

    await imageEmbeddingSyncJob(container)

    expect(state.pending).toEqual([expect.objectContaining({ product_id: catalogue[1], reason: "embed_failed" })])
    expect(state.passes[0].phase).toBe("sweep")
  })
})
