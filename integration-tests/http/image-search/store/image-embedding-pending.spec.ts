import { createServer, IncomingMessage, Server, ServerResponse } from "node:http"
import { AddressInfo } from "node:net"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IFileModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { MercurModules, SellerStatus } from "@mercurjs/types"

import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import imageEmbeddingSyncJob from "../../../../apps/api/src/jobs/image-embedding-sync"

// The product subscriber queues a product whose image it could not embed
// because kayi_visual_search was down; the next job run embeds it from the
// queue alone (the full pass for the model is already complete, so no
// catalogue walk can be what finds it). Test-only Meilisearch, fake model.
const MEILI_HOST = process.env.TEST_MEILISEARCH_HOST ?? "http://127.0.0.1:57700"
const MEILI_KEY = process.env.TEST_MEILISEARCH_MASTER_KEY ?? "integration-meili-master-key-0123456789"
process.env.MEILISEARCH_HOST = MEILI_HOST
process.env.MEILISEARCH_MASTER_KEY = MEILI_KEY
process.env.MINIO_BUCKET = "kayi-media"

jest.setTimeout(240000)

const DIMENSIONS = 768
const MODEL_VERSION = "test-model@pending"
const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)])

type FakeVisualSearch = { server: Server; down: boolean; embedCalls: number }

const startFakeVisualSearch = async (): Promise<FakeVisualSearch> => {
    const fake: FakeVisualSearch = { server: createServer(), down: false, embedCalls: 0 }
    fake.server.on("request", (req: IncomingMessage, res: ServerResponse) => {
        const send = (status: number, body: Record<string, string | number | number[]>): void => {
            res.writeHead(status, { "Content-Type": "application/json" })
            res.end(JSON.stringify(body))
        }
        req.resume()
        req.on("end", () => {
            if (fake.down) {
                return send(503, { error: "busy" })
            }
            if (req.method === "GET" && req.url === "/health") {
                return send(200, { status: "ok", model_version: MODEL_VERSION })
            }
            if (req.method === "POST" && req.url === "/embed") {
                fake.embedCalls += 1
                const vector = Array.from({ length: DIMENSIONS }, (_, index) => (index === 0 ? 1 : 0))
                return send(200, { model_version: MODEL_VERSION, dimensions: DIMENSIONS, vector })
            }
            send(404, { error: "not_found" })
        })
    })
    await new Promise<void>((resolve) => fake.server.listen(0, "127.0.0.1", resolve))
    const { port } = fake.server.address() as AddressInfo
    process.env.VISUAL_SEARCH_URL = `http://127.0.0.1:${port}`
    return fake
}

type EmbeddingService = {
    listImageEmbeddings: (filters: Record<string, string | string[]>) => Promise<{ vector: number[] | null }[]>
    listImageEmbeddingPendings: (filters: Record<string, string | string[]>) => Promise<{ reason: string }[]>
    createImageEmbeddingPasses: (data: Record<string, string | Date | null>) => Promise<{ id: string }>
}

const waitFor = async (check: () => Promise<boolean>, deadline: number = Date.now() + 30000): Promise<void> => {
    if (await check()) {
        return
    }
    if (Date.now() > deadline) {
        throw new Error("condition not reached in time")
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    return waitFor(check, deadline)
}

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("image-embedding-sync pending queue", () => {
            let container: MedusaContainer
            let fake: FakeVisualSearch
            let fileId = ""

            beforeAll(async () => {
                const health = await fetch(`${MEILI_HOST}/health`).catch(() => null)
                if (!health?.ok) {
                    throw new Error(`test Meilisearch is not running at ${MEILI_HOST} (docker start kayi_test_meili)`)
                }
                fake = await startFakeVisualSearch()
                container = getContainer()
            })

            afterAll(async () => {
                if (fileId) {
                    await container.resolve<IFileModuleService>(Modules.FILE).deleteFiles(fileId)
                }
                await new Promise<void>((resolve) => {
                    fake.server.close(() => resolve())
                    fake.server.closeAllConnections()
                })
            })

            it("queues an image changed while the service is down and embeds it on the next run", async () => {
                const embeddings = container.resolve<EmbeddingService>("imageEmbedding")
                await embeddings.createImageEmbeddingPasses({
                    model_version: MODEL_VERSION,
                    phase: "sweep",
                    cursor: null,
                    completed_at: new Date(),
                })

                const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
                const { seller, headers } = await createSellerUser(container, {
                    email: `image-pending-${unique}@medusa.js`,
                    name: `Image Pending ${unique}`,
                })
                await container.resolve(MercurModules.SELLER).updateSellers({ id: seller.id, status: SellerStatus.OPEN })
                const product = await createVendorProduct(api, headers, { title: "Queued lamp", status: "published" })

                const [file] = await container.resolve<IFileModuleService>(Modules.FILE).createFiles([
                    {
                        filename: `image-pending-${unique}.jpg`,
                        mimeType: "image/jpeg",
                        content: JPEG_BYTES.toString("base64"),
                        access: "public",
                    },
                ])
                if (!file) {
                    throw new Error("test image was not stored")
                }
                fileId = file.id

                fake.down = true
                // The workflow, not the product module, emits product.updated.
                await updateProductsWorkflow(container).run({
                    input: {
                        products: [{ id: product.id, images: [{ url: `http://localhost:9002/kayi-media/${file.id}` }] }],
                    },
                })

                await waitFor(async () => (await embeddings.listImageEmbeddingPendings({ product_id: product.id })).length > 0)
                expect(await embeddings.listImageEmbeddingPendings({ product_id: product.id })).toEqual([
                    expect.objectContaining({ reason: "embed_failed" }),
                ])
                expect(await embeddings.listImageEmbeddings({ product_id: product.id })).toHaveLength(0)

                fake.down = false
                await imageEmbeddingSyncJob(container)

                const rows = await embeddings.listImageEmbeddings({ product_id: product.id })
                expect(rows).toHaveLength(1)
                expect(rows[0]?.vector).toHaveLength(DIMENSIONS)
                expect(fake.embedCalls).toBe(1)
                expect(await embeddings.listImageEmbeddingPendings({ product_id: product.id })).toHaveLength(0)
            })
        })
    },
})
