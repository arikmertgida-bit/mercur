import { createServer, IncomingMessage, Server, ServerResponse } from "node:http"
import { AddressInfo } from "node:net"
import { readdirSync, existsSync } from "node:fs"
import { join } from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { MercurModules, SellerStatus } from "@mercurjs/types"

import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { generatePublishableKey, generateStoreHeaders } from "../../../helpers/create-admin-user"
import { reindexProductsById } from "../../../../apps/api/src/lib/search/sync"
import { forEachInSequence, STEP, StepOutcome } from "../../../../apps/api/src/lib/sequential"

// Runs against a real, test-only Meilisearch (never the live kayi_meilisearch):
// `docker start kayi_test_meili` (127.0.0.1:57700, see s39-tools\9e2b2b) or the
// CI service of the same name. kayi_visual_search is replaced by a local fake
// that answers like the real service, so no model runs here.
const MEILI_HOST = process.env.TEST_MEILISEARCH_HOST ?? "http://127.0.0.1:57700"
const MEILI_KEY = process.env.TEST_MEILISEARCH_MASTER_KEY ?? "integration-meili-master-key-0123456789"
process.env.MEILISEARCH_HOST = MEILI_HOST
process.env.MEILISEARCH_MASTER_KEY = MEILI_KEY
process.env.MINIO_BUCKET = "kayi-media"

jest.setTimeout(240000)

const DIMENSIONS = 768
const MODEL_VERSION = "test-model@1"
const ROUTE = "/store/search/image"
const MAX_BYTES = 5 * 1024 * 1024

const unitVector = (axis: number): number[] =>
    Array.from({ length: DIMENSIONS }, (_, index) => (index === axis ? 1 : 0))

const MATCHING_VECTOR = unitVector(0)
const UNRELATED_VECTOR = unitVector(1)

// Smallest byte sequences the backend's signature check accepts.
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)])

type FakeMode = "ok" | "busy" | "invalid" | "too_many_pixels"

type FakeVisualSearch = {
    server: Server
    mode: FakeMode
    embedCalls: number
}

const startFakeVisualSearch = async (): Promise<FakeVisualSearch> => {
    const fake: FakeVisualSearch = { server: createServer(), mode: "ok", embedCalls: 0 }
    fake.server.on("request", (req: IncomingMessage, res: ServerResponse) => {
        const send = (status: number, body: Record<string, string | number | number[]>): void => {
            res.writeHead(status, { "Content-Type": "application/json" })
            res.end(JSON.stringify(body))
        }
        req.resume()
        req.on("end", () => {
            if (req.method === "GET" && req.url === "/health") {
                return send(200, { status: "ok", model_version: MODEL_VERSION })
            }
            if (req.method === "POST" && req.url === "/embed") {
                fake.embedCalls += 1
                if (fake.mode === "busy") {
                    return send(503, { error: "busy" })
                }
                if (fake.mode === "invalid") {
                    return send(422, { error: "invalid_image" })
                }
                if (fake.mode === "too_many_pixels") {
                    return send(413, { error: "too_many_pixels" })
                }
                return send(200, { model_version: MODEL_VERSION, dimensions: DIMENSIONS, vector: MATCHING_VECTOR })
            }
            send(404, { error: "not_found" })
        })
    })
    await new Promise<void>((resolve) => fake.server.listen(0, "127.0.0.1", resolve))
    const { port } = fake.server.address() as AddressInfo
    process.env.VISUAL_SEARCH_URL = `http://127.0.0.1:${port}`
    return fake
}

const stopServer = (server: Server): Promise<void> =>
    new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
    })

const meili = async (path: string, init: RequestInit = {}): Promise<Response> =>
    fetch(`${MEILI_HOST}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${MEILI_KEY}`, "Content-Type": "application/json" },
    })

const waitForMeiliIdle = async (deadline: number = Date.now() + 60000): Promise<void> => {
    const response = await meili("/tasks?statuses=enqueued,processing&limit=1")
    const body = (await response.json()) as { results: unknown[] }
    if (body.results.length === 0) {
        return
    }
    if (Date.now() > deadline) {
        throw new Error("test Meilisearch did not become idle")
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
    return waitForMeiliIdle(deadline)
}

type IndexedDoc = {
    id: string
    seller_status?: string
    in_stock?: boolean
    seller_closed_from_ts?: number
    seller_closed_to_ts?: number
    _vectors?: { image?: { embeddings?: number[][] } | number[][] | null }
}

const getDoc = async (id: string): Promise<IndexedDoc | null> => {
    const response = await meili(`/indexes/products/documents/${id}?retrieveVectors=true`)
    return response.status === 404 ? null : ((await response.json()) as IndexedDoc)
}

let ipCounter = 0
const nextIp = (): string => {
    ipCounter += 1
    return `85.105.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
}

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api, dbConnection }) => {
        describe("Store - image search (POST /store/search/image)", () => {
            let container: MedusaContainer
            let fake: FakeVisualSearch
            let storeHeaders: Record<string, string>
            const ids: Record<"visible" | "unrelated" | "suspended" | "outOfStock" | "closed" | "unpublished", string> = {
                visible: "",
                unrelated: "",
                suspended: "",
                outOfStock: "",
                closed: "",
                unpublished: "",
            }

            const search = (
                body: Buffer,
                options: { ip?: string; contentType?: string; query?: string } = {}
            ) =>
                api.post(`${ROUTE}?${options.query ?? "country_code=tr"}`, body, {
                    headers: {
                        ...storeHeaders,
                        "content-type": options.contentType ?? "image/jpeg",
                        "x-real-ip": options.ip ?? nextIp(),
                    },
                    validateStatus: () => true,
                    maxBodyLength: Infinity,
                    maxContentLength: Infinity,
                })

            const newSeller = async (tag: string): Promise<{ id: string; headers: { headers: Record<string, string> } }> => {
                const unique = `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
                const result = await createSellerUser(container, {
                    email: `image-search-${unique}@medusa.js`,
                    name: `Image Search ${unique}`,
                })
                const sellerModule = container.resolve(MercurModules.SELLER)
                await sellerModule.updateSellers({ id: result.seller.id, status: SellerStatus.OPEN })
                return { id: result.seller.id, headers: result.headers }
            }

            const newProduct = async (
                seller: { headers: { headers: Record<string, string> } },
                title: string,
                vector: number[],
                options: { manageInventory: boolean }
            ): Promise<string> => {
                const product = await createVendorProduct(api, seller.headers, { title, status: "published" })
                const productModule = container.resolve<IProductModuleService>(Modules.PRODUCT)
                const [variant] = product.variants ?? []
                if (!variant) {
                    throw new Error("vendor product has no variant")
                }
                await productModule.updateProductVariants(variant.id, { manage_inventory: options.manageInventory })
                const updated = await productModule.updateProducts(product.id, {
                    images: [{ url: `http://localhost:9002/kayi-media/image-search/${product.id}.jpg` }],
                })
                const image = updated.images?.[0]
                if (!image) {
                    throw new Error("product image was not created")
                }
                await container.resolve("imageEmbedding").createImageEmbeddings({
                    image_id: image.id,
                    product_id: product.id,
                    url: image.url,
                    model_version: MODEL_VERSION,
                    vector,
                    skip_reason: null,
                })
                return product.id
            }

            const countAllRows = async (): Promise<Record<string, number>> => {
                const { rows: tables } = await dbConnection.raw(
                    "select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name"
                )
                const entries = await Promise.all(
                    (tables as { table_name: string }[]).map(async ({ table_name: table }) => {
                        const { rows } = await dbConnection.raw(`select count(*)::int as n from "${table}"`)
                        return [table, rows[0].n as number] as const
                    })
                )
                return Object.fromEntries(entries)
            }

            const countFiles = (dir: string): number =>
                existsSync(dir)
                    ? readdirSync(dir, { withFileTypes: true }).reduce(
                          (total, entry) => total + (entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1),
                          0
                      )
                    : 0

            beforeAll(async () => {
                const health = await fetch(`${MEILI_HOST}/health`).catch(() => null)
                if (!health?.ok) {
                    throw new Error(`test Meilisearch is not running at ${MEILI_HOST} (docker start kayi_test_meili)`)
                }
                await meili("/indexes/products", { method: "DELETE" })
                await waitForMeiliIdle()

                fake = await startFakeVisualSearch()
                container = getContainer()
                storeHeaders = generateStoreHeaders({ publishableKey: await generatePublishableKey(container) }).headers

                const open = await newSeller("open")
                const suspended = await newSeller("suspended")
                const closed = await newSeller("closed")

                ids.visible = await newProduct(open, "Visible lamp", MATCHING_VECTOR, { manageInventory: false })
                ids.unrelated = await newProduct(open, "Unrelated chair", UNRELATED_VECTOR, { manageInventory: false })
                ids.outOfStock = await newProduct(open, "Out of stock lamp", MATCHING_VECTOR, { manageInventory: true })
                ids.unpublished = await newProduct(open, "Withdrawn lamp", MATCHING_VECTOR, { manageInventory: false })
                ids.suspended = await newProduct(suspended, "Suspended seller lamp", MATCHING_VECTOR, { manageInventory: false })
                ids.closed = await newProduct(closed, "Closed seller lamp", MATCHING_VECTOR, { manageInventory: false })

                const sellerModule = container.resolve(MercurModules.SELLER)
                await sellerModule.updateSellers({ id: suspended.id, status: SellerStatus.SUSPENDED })
                const now = Date.now()
                await sellerModule.updateSellers({
                    id: closed.id,
                    closed_from: new Date(now - 60 * 60 * 1000),
                    closed_to: new Date(now + 24 * 60 * 60 * 1000),
                })
                await container
                    .resolve<IProductModuleService>(Modules.PRODUCT)
                    .updateProducts(ids.unpublished, { status: "draft" })

                // Subscribers reindex on their own; let them finish, then write
                // the final state once more so no late write is left behind.
                await new Promise((resolve) => setTimeout(resolve, 2000))
                await waitForMeiliIdle()
                await reindexProductsById(container, Object.values(ids))
                await waitForMeiliIdle()
            })

            afterAll(async () => {
                await stopServer(fake.server)
            })

            it("indexes the fixtures the way the filter cases need (precondition)", async () => {
                const visible = await getDoc(ids.visible)
                expect(visible).toEqual(expect.objectContaining({ seller_status: "open", in_stock: true }))
                expect(JSON.stringify(visible?._vectors)).toContain("1")
                expect(await getDoc(ids.suspended)).toEqual(expect.objectContaining({ seller_status: "suspended" }))
                expect(await getDoc(ids.outOfStock)).toEqual(expect.objectContaining({ in_stock: false }))
                const closed = await getDoc(ids.closed)
                expect(closed?.seller_closed_from_ts).toBeLessThan(Date.now())
                expect(closed?.seller_closed_to_ts).toBeGreaterThan(Date.now())
                expect(await getDoc(ids.unpublished)).toBeNull()
            })

            it("returns only products the storefront may show, above the score threshold", async () => {
                const response = await search(JPEG_BYTES)
                expect(response.status).toBe(200)
                const returned = response.data.products.map((product: { id: string }) => product.id)
                expect(returned).toEqual([ids.visible])
                expect(returned).not.toContain(ids.suspended)
                expect(returned).not.toContain(ids.outOfStock)
                expect(returned).not.toContain(ids.closed)
                expect(returned).not.toContain(ids.unpublished)
                expect(returned).not.toContain(ids.unrelated)
                expect(JSON.stringify(response.data)).not.toContain("_vectors")
                expect(response.data).toEqual(
                    expect.objectContaining({
                        count: 1,
                        limit: 24,
                        promotions: expect.any(Object),
                        reference_prices: expect.any(Object),
                        campaign_windows: expect.any(Object),
                    })
                )
            })

            it("writes the customer's image nowhere: database, files and stored vectors are unchanged", async () => {
                await waitForMeiliIdle()
                const staticDir = join(process.cwd(), "static")
                const uploadsDir = join(process.cwd(), "uploads")
                const rowsBefore = await countAllRows()
                const filesBefore = countFiles(staticDir) + countFiles(uploadsDir)
                const embeddingsBefore = await container.resolve("imageEmbedding").listImageEmbeddings({})
                const tasksBefore = await (await meili("/tasks?limit=1")).json()

                const response = await search(JPEG_BYTES)
                expect(response.status).toBe(200)

                expect(await countAllRows()).toEqual(rowsBefore)
                expect(countFiles(staticDir) + countFiles(uploadsDir)).toBe(filesBefore)
                expect(await container.resolve("imageEmbedding").listImageEmbeddings({})).toHaveLength(
                    embeddingsBefore.length
                )
                // No Meilisearch write either: the newest task is still the same one.
                expect(await (await meili("/tasks?limit=1")).json()).toEqual(tasksBefore)
            })

            it("answers 400 to an empty body", async () => {
                const response = await search(Buffer.alloc(0))
                expect(response.status).toBe(400)
                expect(response.data.type).toBe("image_empty")
            })

            it("reports both limits in the RateLimit header instead of the hourly one overwriting the minute one", async () => {
                const ip = nextIp()
                await search(Buffer.alloc(0), { ip })
                const response = await search(Buffer.alloc(0), { ip })
                expect(String(response.headers["ratelimit"])).toMatch(/"image-search-minute"; r=8; t=\d+/)
                expect(String(response.headers["ratelimit"])).toMatch(/"image-search-hour"; r=58; t=\d+/)
            })

            it("answers 415 when the bytes are not JPEG/PNG/WebP, whatever the Content-Type says", async () => {
                const calls = fake.embedCalls
                const response = await search(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), {
                    contentType: "image/jpeg",
                })
                expect(response.status).toBe(415)
                expect(response.data.type).toBe("image_unsupported_type")
                expect(fake.embedCalls).toBe(calls)
            })

            it("answers 413 to a body over 5 MB without dropping the connection", async () => {
                const calls = fake.embedCalls
                const response = await search(Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_BYTES)]))
                expect(response.status).toBe(413)
                expect(response.data.type).toBe("image_too_large")
                expect(fake.embedCalls).toBe(calls)
            })

            it("answers 400 to a missing country code", async () => {
                const response = await search(JPEG_BYTES, { query: "" })
                expect(response.status).toBe(400)
                expect(response.data.type).toBe("invalid_query")
            })

            it.each([
                ["busy", 503, "image_search_unavailable"],
                ["invalid", 422, "image_invalid"],
                ["too_many_pixels", 413, "image_too_large"],
            ] as const)("maps a visual search %s answer to %i", async (mode, status, type) => {
                fake.mode = mode
                try {
                    const response = await search(JPEG_BYTES)
                    expect(response.status).toBe(status)
                    expect(response.data.type).toBe(type)
                } finally {
                    fake.mode = "ok"
                }
            })

            it("answers 503 when the visual search service cannot be reached", async () => {
                const { port } = fake.server.address() as AddressInfo
                await stopServer(fake.server)
                try {
                    const response = await search(JPEG_BYTES)
                    expect(response.status).toBe(503)
                    expect(response.data.type).toBe("image_search_unavailable")
                } finally {
                    await new Promise<void>((resolve) => fake.server.listen(port, "127.0.0.1", resolve))
                }
            })

            it("refuses the 11th search in a minute with 429 before reading the body, and leaves the auth limit alone", async () => {
                const ip = nextIp()
                // One after another: the limiter counts each request as it arrives.
                await forEachInSequence(Array.from({ length: 10 }, (_, attempt) => attempt), async (): Promise<StepOutcome> => {
                    const response = await search(Buffer.alloc(0), { ip })
                    expect(response.status).toBe(400)
                    return STEP.continue
                })
                const calls = fake.embedCalls
                const refused = await search(Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_BYTES)]), { ip })
                expect(refused.status).toBe(429)
                expect(refused.data.type).toBe("image_search_rate_limited")
                expect(fake.embedCalls).toBe(calls)

                // Another visitor is not affected.
                expect((await search(JPEG_BYTES)).status).toBe(200)

                // The auth limiter keeps its own bucket for the same address.
                const login = await api.post(
                    "/auth/customer/emailpass",
                    { email: "nobody@medusa.js", password: "wrong-password" },
                    { headers: { "x-real-ip": ip }, validateStatus: () => true }
                )
                expect(login.status).toBe(401)
            })
        })
    },
})
