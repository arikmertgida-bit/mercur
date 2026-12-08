import {
  FetchLike,
  REJECTION_REASON,
  VisualSearchClient,
  VisualSearchRejectedError,
  VisualSearchUnavailableError,
} from "../client"
import { detectImageMime, EMBEDDING_DIMENSIONS, IMAGE_MIME } from "../constants"

const BASE_URL = "http://visual-search:7800"
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])

const vector = (length: number): number[] => Array.from({ length }, (_, i) => i / length)

const jsonResponse = (status: number, body: Record<string, string | number | number[]>): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

type Call = { url: string; init: RequestInit }

const clientReturning = (response: Response | Error): { client: VisualSearchClient; calls: Call[] } => {
  const calls: Call[] = []
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init })
    if (response instanceof Error) {
      throw response
    }
    return response
  }
  return { client: new VisualSearchClient({ baseUrl: `${BASE_URL}/`, fetchImpl }), calls }
}

describe("visual search client", () => {
  it("posts the raw bytes with the detected type and returns the 768 vector", async () => {
    const { client, calls } = clientReturning(
      jsonResponse(200, { model_version: "siglip2@dedd1e35", dimensions: 768, vector: vector(768) })
    )

    const result = await client.embed(JPEG, IMAGE_MIME.jpeg)

    expect(result.model_version).toBe("siglip2@dedd1e35")
    expect(result.vector).toHaveLength(EMBEDDING_DIMENSIONS)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(`${BASE_URL}/embed`)
    expect(calls[0]?.init.method).toBe("POST")
    expect(calls[0]?.init.headers).toEqual({ "Content-Type": "image/jpeg" })
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    ["a vector of the wrong length", { model_version: "m", dimensions: 768, vector: vector(767) }],
    ["the wrong dimensions field", { model_version: "m", dimensions: 512, vector: vector(768) }],
    ["no model version", { model_version: "", dimensions: 768, vector: vector(768) }],
  ])("treats %s as an unusable answer", async (_label, body) => {
    const { client } = clientReturning(jsonResponse(200, body))
    await expect(client.embed(JPEG, IMAGE_MIME.jpeg)).rejects.toBeInstanceOf(VisualSearchUnavailableError)
  })

  it("treats a body that is not JSON as an unusable answer", async () => {
    const { client } = clientReturning(new Response("<html>", { status: 200 }))
    await expect(client.embed(JPEG, IMAGE_MIME.jpeg)).rejects.toMatchObject({ reason: "invalid_json" })
  })

  it.each([
    [413, "too_many_pixels", REJECTION_REASON.tooLarge],
    [413, "body_too_large", REJECTION_REASON.tooLarge],
    [415, "unsupported_media_type", REJECTION_REASON.unsupported],
    [422, "invalid_image", REJECTION_REASON.invalidImage],
    [400, "empty_body", REJECTION_REASON.invalidImage],
  ])("maps %i %s to a rejection of the image", async (status, code, reason) => {
    const { client } = clientReturning(jsonResponse(status, { error: code }))
    const error = await client.embed(JPEG, IMAGE_MIME.jpeg).catch((e: Error) => e)
    expect(error).toBeInstanceOf(VisualSearchRejectedError)
    expect(error).toMatchObject({ reason, code })
  })

  it.each([
    [503, "busy"],
    [504, "timeout"],
    [500, "internal"],
  ])("maps %i %s to service unavailable", async (status, code) => {
    const { client } = clientReturning(jsonResponse(status, { error: code }))
    await expect(client.embed(JPEG, IMAGE_MIME.jpeg)).rejects.toMatchObject({
      name: "VisualSearchUnavailableError",
      reason: code,
    })
  })

  it("maps a refused connection and a timeout to service unavailable", async () => {
    const refused = clientReturning(new TypeError("fetch failed"))
    await expect(refused.client.embed(JPEG, IMAGE_MIME.jpeg)).rejects.toMatchObject({ reason: "unreachable" })

    const timeout = new Error("The operation was aborted due to timeout")
    timeout.name = "TimeoutError"
    const slow = clientReturning(timeout)
    await expect(slow.client.embed(JPEG, IMAGE_MIME.jpeg)).rejects.toMatchObject({ reason: "timeout" })
  })

  it("reads the live model version from /health", async () => {
    const { client, calls } = clientReturning(jsonResponse(200, { status: "ok", model_version: "siglip2@x" }))
    await expect(client.modelVersion()).resolves.toBe("siglip2@x")
    expect(calls[0]?.url).toBe(`${BASE_URL}/health`)
  })
})

describe("detectImageMime", () => {
  it("reads JPEG, PNG and WebP from the bytes and nothing else", () => {
    expect(detectImageMime(JPEG)).toBe(IMAGE_MIME.jpeg)
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(IMAGE_MIME.png)
    expect(detectImageMime(Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ", "latin1"))).toBe(IMAGE_MIME.webp)
    expect(detectImageMime(Buffer.from("RIFF\u0000\u0000\u0000\u0000WAVEfmt ", "latin1"))).toBeNull()
    expect(detectImageMime(Buffer.from("GIF89a"))).toBeNull()
    expect(detectImageMime(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull()
    expect(detectImageMime(Buffer.from([0xff, 0xd8]))).toBeNull()
  })
})
