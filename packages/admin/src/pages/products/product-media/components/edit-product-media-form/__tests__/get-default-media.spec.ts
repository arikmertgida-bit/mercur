import { describe, expect, it } from "vitest"

import { getDefaultMedia } from "../get-default-media"

describe("getDefaultMedia", () => {
  it("keeps product image ids", () => {
    expect(
      getDefaultMedia([{ id: "img_1", url: "http://files/a.jpg" }], "http://files/a.jpg")
    ).toEqual([
      { id: "img_1", url: "http://files/a.jpg", isThumbnail: true, file: null },
    ])
  })

  it("adds a thumbnail that is not among the images without an id, so saving never sends an id the product does not have", () => {
    expect(
      getDefaultMedia([{ id: "img_1", url: "http://files/a.jpg" }], "http://files/thumb.jpg")
    ).toEqual([
      { url: "http://files/thumb.jpg", isThumbnail: true, file: null },
      { id: "img_1", url: "http://files/a.jpg", isThumbnail: false, file: null },
    ])
  })

  it("returns nothing for a product without images or thumbnail", () => {
    expect(getDefaultMedia(null, null)).toEqual([])
  })
})
