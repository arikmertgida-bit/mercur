// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Component } from "../index"

type MetadataPayload = { metadata?: Record<string, string> | null }
type SubmitHook = (params: MetadataPayload) => Promise<void>

const mutateAsync = vi.hoisted(() => vi.fn<SubmitHook>())
const submitted = vi.hoisted((): { hook: SubmitHook | null } => ({
  hook: null,
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  useRequiredParam: (): string => "iitem_1",
}))

vi.mock("@hooks/api", () => ({
  useInventoryItem: () => ({
    inventory_item: { id: "iitem_1", metadata: { color: "red" } },
    isPending: false,
    isError: false,
    error: null,
  }),
  useUpdateInventoryItem: () => ({ mutateAsync, isPending: false }),
}))

vi.mock("@components/forms/metadata-form", () => ({
  MetadataForm: ({ hook }: { hook: SubmitHook }): ReactNode => {
    submitted.hook = hook
    return null
  },
}))

afterEach(() => {
  cleanup()
  mutateAsync.mockReset()
  submitted.hook = null
})

describe("inventory item metadata page", () => {
  it("sends null when every row is removed, so the metadata is cleared", async () => {
    mutateAsync.mockResolvedValue()
    render(<Component />)

    await submitted.hook?.({ metadata: null })

    expect(mutateAsync).toHaveBeenCalledWith({ metadata: null })
  })

  it("hands the rejection to the form, which shows it", async () => {
    mutateAsync.mockRejectedValue(new Error("refused"))
    render(<Component />)

    await expect(submitted.hook?.({ metadata: { a: "1" } })).rejects.toThrow(
      "refused"
    )
  })
})
