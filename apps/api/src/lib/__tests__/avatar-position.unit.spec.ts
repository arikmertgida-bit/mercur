import { extractAvatarPosition } from "../graph-schemas"

describe("extractAvatarPosition", () => {
  it("reads a saved position from the customer's metadata", () => {
    expect(extractAvatarPosition({ avatar_position: { x: 30, y: 60 } })).toEqual({ x: 30, y: 60 })
    expect(extractAvatarPosition({ avatar_position: { x: 0, y: 100 } })).toEqual({ x: 0, y: 100 })
  })

  it("rounds to whole percentages", () => {
    expect(extractAvatarPosition({ avatar_position: { x: 33.4, y: 66.6 } })).toEqual({ x: 33, y: 67 })
  })

  it("returns null when nothing usable is saved", () => {
    expect(extractAvatarPosition(null)).toBeNull()
    expect(extractAvatarPosition(undefined)).toBeNull()
    expect(extractAvatarPosition({})).toBeNull()
    expect(extractAvatarPosition({ avatar_position: "50% 50%" })).toBeNull()
    expect(extractAvatarPosition({ avatar_position: { x: -1, y: 50 } })).toBeNull()
    expect(extractAvatarPosition({ avatar_position: { x: 50, y: 101 } })).toBeNull()
    expect(extractAvatarPosition({ avatar_position: { x: 50 } })).toBeNull()
  })
})
