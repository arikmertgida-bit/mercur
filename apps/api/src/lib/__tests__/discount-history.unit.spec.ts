import { assessDiscountHistory, loadReferencePrices, SnapshotRecord } from "../reference-price"

// 09:00 UTC = 12:00 Istanbul on 25 Dec.
const NOW = new Date("2026-12-25T09:00:00.000Z")

function day(offset: number, from = "2026-12-25"): string {
  const date = new Date(`${from}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function tracked(firstOffset: number, lastOffset: number): Set<string> {
  const dates = new Set<string>()
  for (let offset = firstOffset; offset <= lastOffset; offset += 1) {
    dates.add(day(offset))
  }
  return dates
}

describe("assessDiscountHistory", () => {
  it("lets a discount start today after ten tracked days", () => {
    expect(assessDiscountHistory(tracked(-10, -1), NOW, NOW)).toEqual({
      missing_days: 0,
      earliest_start_date: "2026-12-25",
    })
  })

  it("counts the untracked days before a start today and names the first allowed day", () => {
    // Listed on 22 Dec: 15..21 Dec were never tracked.
    expect(assessDiscountHistory(tracked(-3, -1), NOW, NOW)).toEqual({
      missing_days: 7,
      earliest_start_date: "2027-01-01",
    })
  })

  it("needs ten more days for a product with no history at all", () => {
    expect(assessDiscountHistory(new Set(), NOW, NOW)).toEqual({
      missing_days: 10,
      earliest_start_date: "2027-01-04",
    })
  })

  it("measures a future start against the ten days before that start", () => {
    // Listed on 22 Dec, campaign from 1 Jan: 22..31 Dec are tracked or still to come.
    const startsAt = new Date("2027-01-01T00:00:00+03:00")
    expect(assessDiscountHistory(tracked(-3, -1), startsAt, NOW).missing_days).toBe(0)
  })

  it("still refuses a future start whose window reaches back into a gap", () => {
    // Campaign from 28 Dec: 18..27 Dec, of which 18..21 were never tracked.
    const startsAt = new Date("2026-12-28T00:00:00+03:00")
    expect(assessDiscountHistory(tracked(-3, -1), startsAt, NOW)).toEqual({
      missing_days: 4,
      earliest_start_date: "2027-01-01",
    })
  })

  it("treats a start in the past as starting today", () => {
    const startsAt = new Date("2026-12-01T00:00:00+03:00")
    expect(assessDiscountHistory(tracked(-10, -1), startsAt, NOW).missing_days).toBe(0)
    expect(assessDiscountHistory(tracked(-3, -1), startsAt, NOW).missing_days).toBe(7)
  })

  it("dates a start just after Istanbul midnight to the Istanbul day", () => {
    // 21:30 UTC on 30 Dec is 00:30 on 31 Dec in Istanbul: window 21..30 Dec.
    const startsAt = new Date("2026-12-30T21:30:00.000Z")
    expect(assessDiscountHistory(tracked(-4, -1), startsAt, NOW).missing_days).toBe(0)
    expect(assessDiscountHistory(tracked(-3, -1), startsAt, NOW).missing_days).toBe(1)
  })

  it.each([
    [-10, true],
    [-9, false],
  ] as const)("agrees with the storefront's has_full_history when history starts %i days back", async (first, expected) => {
    jest.useFakeTimers({ now: NOW })
    try {
      const dates = tracked(first, -1)
      const rows: SnapshotRecord[] = [...dates].map((captured_date) => ({
        variant_id: "variant_1",
        amount: 100,
        captured_date,
      }))
      const reference = await loadReferencePrices(
        {
          listVariantPriceSnapshots: async (filters) =>
            rows.filter((row) => row.captured_date >= filters.captured_date.$gte),
        },
        ["variant_1"],
        "try",
        new Map([["variant_1", NOW.toISOString()]])
      )
      expect(reference.get("variant_1")?.has_full_history).toBe(expected)
      expect(assessDiscountHistory(dates, NOW, NOW).missing_days === 0).toBe(expected)
    } finally {
      jest.useRealTimers()
    }
  })
})
