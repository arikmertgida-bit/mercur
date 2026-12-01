import {
  AdminCreateFilter,
  AdminUpdateFilter,
} from "../../api/admin/messages/filters/validators"

// `regex` rules are built-in only; the schemas are the only guard.
describe("custom filter rule schemas", () => {
  it("reject the regex match type", () => {
    expect(
      AdminCreateFilter.safeParse({ match_type: "regex", pattern: "a+" }).success
    ).toBe(false)
    expect(AdminUpdateFilter.safeParse({ match_type: "regex" }).success).toBe(false)
  })

  it("accept the custom match types", () => {
    expect(
      AdminCreateFilter.safeParse({ match_type: "contains", pattern: "a" }).success
    ).toBe(true)
    expect(AdminUpdateFilter.safeParse({ match_type: "exact" }).success).toBe(true)
  })
})
