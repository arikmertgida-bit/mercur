// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { queryClient } from "../../../lib/query-client"
import {
  useDeleteFulfillmentServiceZone,
  useUpdateFulfillmentSetServiceZone,
} from "../fulfillment-sets"

const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
)

const stubFetch = (): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(
    async (): Promise<Response> =>
      new Response(JSON.stringify({ id: "serzo_1", object: "service_zone", deleted: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

const requestedUrl = (fetchMock: ReturnType<typeof vi.fn>): string =>
  String(fetchMock.mock.calls[0]?.[0])

// A service zone lives under its fulfillment set: both ids belong in the path.
describe("fulfillment set service zone hooks", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("updates the zone under its own fulfillment set", async () => {
    const fetchMock = stubFetch()
    const { result } = renderHook(
      () => useUpdateFulfillmentSetServiceZone("fuset_1", "serzo_1"),
      { wrapper }
    )

    await act(async () => {
      await result.current.mutateAsync({ name: "Zone" })
    })

    expect(requestedUrl(fetchMock)).toContain(
      "/admin/fulfillment-sets/fuset_1/service-zones/serzo_1"
    )
  })

  it("deletes the zone under its own fulfillment set", async () => {
    const fetchMock = stubFetch()
    const { result } = renderHook(
      () => useDeleteFulfillmentServiceZone("fuset_1", "serzo_1"),
      { wrapper }
    )

    await act(async () => {
      await result.current.mutateAsync()
    })

    expect(requestedUrl(fetchMock)).toContain(
      "/admin/fulfillment-sets/fuset_1/service-zones/serzo_1"
    )
  })
})
