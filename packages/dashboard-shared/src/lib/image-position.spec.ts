import { describe, expect, it } from "vitest"

import { parseImagePosition, toObjectPosition } from "./image-position"

describe("customer image position", () => {
  it("reads whole percentages", () => {
    expect(parseImagePosition({ x: 10, y: 90 })).toEqual({ x: 10, y: 90 })
    expect(parseImagePosition({ x: 10.4, y: 89.6 })).toEqual({ x: 10, y: 90 })
  })

  it("rejects anything outside 0-100 or of the wrong shape", () => {
    expect(parseImagePosition(undefined)).toBeNull()
    expect(parseImagePosition(null)).toBeNull()
    expect(parseImagePosition("50% 50%")).toBeNull()
    expect(parseImagePosition({ x: 101, y: 0 })).toBeNull()
    expect(parseImagePosition({ x: 0 })).toBeNull()
  })

  it("turns a position into a CSS object-position, centred when unset", () => {
    expect(toObjectPosition({ x: 25, y: 75 })).toBe("25% 75%")
    expect(toObjectPosition(null)).toBe("50% 50%")
    expect(toObjectPosition(undefined)).toBe("50% 50%")
  })
})
