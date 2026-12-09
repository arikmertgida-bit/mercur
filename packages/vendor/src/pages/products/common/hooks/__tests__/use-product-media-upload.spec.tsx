// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

const { uploadMock } = vi.hoisted(() => ({ uploadMock: vi.fn() }))

vi.mock("@lib/client", () => ({
  sdk: { vendor: { uploads: { mutate: uploadMock } } },
}))

import {
  ProductMediaUploadProvider,
  useProductMediaUpload,
} from "../use-product-media-upload"

const wrapper = ({ children }: { children: ReactNode }) => (
  <ProductMediaUploadProvider>{children}</ProductMediaUploadProvider>
)

describe("ProductMediaUploadProvider.resolveMedia", () => {
  afterEach(() => {
    cleanup()
    uploadMock.mockReset()
  })

  it("keeps existing image ids and never passes an upload's storage id as a product image id", async () => {
    uploadMock.mockResolvedValue({
      files: [{ id: "wg2lvx", url: "http://files/new.jpg" }],
    })
    const file = new File(["x"], "new.jpg", { type: "image/jpeg" })
    const { result } = renderHook(() => useProductMediaUpload(), { wrapper })

    act(() => {
      result.current.registerFiles([{ id: "client-1", file }])
    })
    await waitFor(() => expect(result.current.isUploading).toBe(false))

    const resolved = result.current.resolveMedia([
      { id: "img_existing", url: "http://files/old.jpg", isThumbnail: true, file: null },
      { id: "client-1", url: "blob:local", isThumbnail: false, file },
    ])

    expect(resolved).toEqual([
      { id: "img_existing", url: "http://files/old.jpg", isThumbnail: true },
      { url: "http://files/new.jpg", isThumbnail: false, clientMediaId: "client-1" },
    ])
  })
})
