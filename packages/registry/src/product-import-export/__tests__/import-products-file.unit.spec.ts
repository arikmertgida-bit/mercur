import { createClient, InferClient } from "@mercurjs/client"

import { Routes } from "../../../.mercur"
import { importProductsFile } from "../vendor/hooks/api/product-import-export"

// ESM-only package; the request under test needs none of its components.
jest.mock(
  "@mercurjs/dashboard-shared",
  () => ({
    queryKeysFactory: (key: string) => ({ lists: () => [key, "list"] }),
  }),
  { virtual: true }
)

jest.mock("../vendor/lib/client", () => {
  const client: InferClient<Routes> = createClient<Routes>({
    baseUrl: "http://localhost:9000",
  })
  return { client }
})

describe("importProductsFile", () => {
  const sent: RequestInit[] = []
  const originalFetch = global.fetch

  beforeEach(() => {
    sent.length = 0
    global.fetch = async (_url, init) => {
      if (init) {
        sent.push(init)
      }
      return Response.json({ summary: { created: 2 } })
    }
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("sends the file as multipart and leaves the boundary to the browser", async () => {
    const file = new File(["title\nShirt"], "products.csv", { type: "text/csv" })

    await expect(importProductsFile(file)).resolves.toEqual({
      summary: { created: 2 },
    })

    expect(sent).toHaveLength(1)
    const [request] = sent
    const body = request?.body
    if (!(body instanceof FormData)) {
      throw new Error("expected a FormData body")
    }
    expect(body.get("file")).toBeInstanceOf(File)
    expect(new Headers(request?.headers).get("Content-Type")).toBeNull()
  })
})
