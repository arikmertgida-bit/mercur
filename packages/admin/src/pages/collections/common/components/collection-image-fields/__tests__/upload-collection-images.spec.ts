import { beforeEach, describe, expect, it, vi } from "vitest"

const { uploadMutate } = vi.hoisted(() => ({ uploadMutate: vi.fn() }))

vi.mock("@lib/client", () => ({
  sdk: { admin: { uploads: { mutate: uploadMutate } } },
}))

import { uploadCollectionImages } from "../upload-collection-images"

const file = new File(["x"], "icon.png", { type: "image/png" })

// Before 9h-5 a failed upload threw out of the form's handleSubmit: no toast,
// an unhandled rejection, and the save button never showed it was busy.
describe("uploadCollectionImages", () => {
  beforeEach(() => {
    uploadMutate.mockReset()
  })

  it("returns the upload error instead of throwing", async () => {
    uploadMutate.mockRejectedValue(new Error("Dosya çok büyük"))

    await expect(
      uploadCollectionImages({
        media: [{ url: "blob:y", file, is_thumbnail: false, is_banner: false }],
      })
    ).resolves.toEqual({ ok: false, message: "Dosya çok büyük" })
  })

  it("returns the payload with uploaded and kept urls", async () => {
    uploadMutate.mockResolvedValue({ files: [{ url: "https://cdn/new.png" }] })

    await expect(
      uploadCollectionImages({ icon: { url: "blob:x", file } })
    ).resolves.toEqual({ ok: true, payload: { icon: "https://cdn/new.png" } })
  })
})
