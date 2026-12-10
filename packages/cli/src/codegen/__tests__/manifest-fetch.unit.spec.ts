import { FETCH_RETRIES, fetchManifest } from "../manifest-fetch"

type Answer = { ok: boolean; status: number; body?: Record<string, string> } | Error

const mockFetch = (answers: Answer[]) => {
  const calls: number[] = []
  const started = Date.now()
  const fetchMock = jest.fn(async () => {
    calls.push(Date.now() - started)
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]
    if (answer instanceof Error) {
      throw answer
    }
    return {
      ok: answer.ok,
      status: answer.status,
      json: async () => answer.body,
    }
  })
  global.fetch = fetchMock as unknown as typeof fetch
  return { fetchMock, calls }
}

describe("fetchManifest", () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
  })

  it("returns the first good answer after failed attempts", async () => {
    const { fetchMock } = mockFetch([
      new Error("network down"),
      { ok: false, status: 503 },
      { ok: true, status: 200, body: { "/admin/x": "core" } },
    ])

    await expect(fetchManifest("https://example.test/m.json", 1)).resolves.toEqual({
      "/admin/x": "core",
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("stops at the first good answer", async () => {
    const { fetchMock } = mockFetch([{ ok: true, status: 200, body: { a: "b" } }])

    await fetchManifest("https://example.test/m.json", 1)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("throws the last error once every attempt failed, waiting longer each time", async () => {
    const { fetchMock, calls } = mockFetch([
      new Error("first"),
      new Error("second"),
      { ok: false, status: 500 },
    ])

    await expect(fetchManifest("https://example.test/m.json", 20)).rejects.toThrow(
      "Request failed with status 500"
    )
    expect(fetchMock).toHaveBeenCalledTimes(FETCH_RETRIES + 1)
    const gaps = calls.slice(1).map((at, i) => at - calls[i])
    expect(gaps[0]).toBeGreaterThanOrEqual(15)
    expect(gaps[1]).toBeGreaterThanOrEqual(35)
  })

  it("rejects a manifest of the wrong shape", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ a: 1 }),
    })) as unknown as typeof fetch

    await expect(fetchManifest("https://example.test/m.json", 1)).rejects.toThrow()
  })
})
