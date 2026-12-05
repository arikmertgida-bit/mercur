import { beforeEach, describe, expect, it, vi } from "vitest"

const { uploadMutate } = vi.hoisted(() => ({ uploadMutate: vi.fn() }))

vi.mock("@lib/client", () => ({
  sdk: { admin: { uploads: { mutate: uploadMutate } } },
}))

import { uploadCategoryImages } from "../upload-category-images"

const file = new File(["x"], "icon.png", { type: "image/png" })

// Before 9h-5 a failed upload threw out of the form's handleSubmit: no toast,
// an unhandled rejection, and the save button never showed it was busy.
describe("uploadCategoryImages", () => {
  beforeEach(() => {
    uploadMutate.mockReset()
  })

  it("returns the upload error instead of throwing", async () => {
    uploadMutate.mockRejectedValue(new Error("Dosya çok büyük"))

    await expect(
      uploadCategoryImages({ icon: { url: "blob:x", file } })
    ).resolves.toEqual({ ok: false, message: "Dosya çok büyük" })
  })

  it("returns the payload with uploaded and kept urls", async () => {
    uploadMutate.mockResolvedValue({ files: [{ url: "https://cdn/new.png" }] })

    await expect(
      uploadCategoryImages({
        media: [
          { url: "https://cdn/old.png", is_thumbnail: true, is_banner: false },
          { url: "blob:y", file, is_thumbnail: false, is_banner: true },
        ],
        icon: null,
      })
    ).resolves.toEqual({
      ok: true,
      payload: {
        media: [
          { url: "https://cdn/old.png", is_thumbnail: true, is_banner: false, rank: 0 },
          { url: "https://cdn/new.png", is_thumbnail: false, is_banner: true, rank: 1 },
        ],
        icon: null,
      },
    })
  })
})
