import { loadReferencePrices, SnapshotReader, SnapshotRecord } from "../reference-price"

const NOW = new Date("2026-12-25T09:00:00.000Z")

function day(offset: number, from = "2026-12-01"): string {
  const date = new Date(`${from}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function series(variantId: string, firstDay: string, lastDay: string, amount: number): SnapshotRecord[] {
  const rows: SnapshotRecord[] = []
  for (let current = firstDay; current <= lastDay; current = day(1, current)) {
    rows.push({ variant_id: variantId, amount, captured_date: current })
  }
  return rows
}

function reader(rows: SnapshotRecord[]): SnapshotReader {
  return {
    listVariantPriceSnapshots: async (filters) =>
      rows.filter(
        (row) =>
          filters.variant_id.includes(row.variant_id) &&
          row.captured_date >= filters.captured_date.$gte
      ),
  }
}

describe("loadReferencePrices", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it("counts only the days before the discount began as history", async () => {
    // Product listed on 12 Dec, promotion from 15 Dec: three tracked days
    // before the discount, however long the campaign has run since.
    const rows = series("v1", "2026-12-12", "2026-12-25", 1000)
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map([["v1", "2026-12-15T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: false })
  })

  it("keeps the pre-sale floor for a price list sale instead of the sale price", async () => {
    const rows = [
      ...series("v1", "2026-12-01", "2026-12-14", 1000),
      ...series("v1", "2026-12-15", "2026-12-25", 800),
    ]
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map(),
      new Map([["v1", "2026-12-15T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: true })
  })

  it("prefers the price list start over a promotion start", async () => {
    const rows = [
      ...series("v1", "2026-11-25", "2026-12-04", 900),
      ...series("v1", "2026-12-05", "2026-12-14", 1000),
      ...series("v1", "2026-12-15", "2026-12-25", 800),
    ]
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map([["v1", "2026-12-05T07:00:00.000Z"]]),
      new Map([["v1", "2026-12-15T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: true })
  })

  it("keeps the pre-campaign floor when the price is raised mid-promotion", async () => {
    const rows = [
      ...series("v1", "2026-12-05", "2026-12-14", 1000),
      ...series("v1", "2026-12-15", "2026-12-25", 1500),
    ]
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map([["v1", "2026-12-15T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: true })
  })

  it("follows a mid-promotion price cut down, never up", async () => {
    const rows = [
      ...series("v1", "2026-12-05", "2026-12-14", 1000),
      ...series("v1", "2026-12-15", "2026-12-25", 900),
    ]
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map([["v1", "2026-12-15T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 900, has_full_history: true })
  })

  it("remembers a dip after the price goes back up", async () => {
    const rows = [
      ...series("v1", "2026-12-15", "2026-12-19", 1000),
      { variant_id: "v1", amount: 700, captured_date: "2026-12-20" },
      ...series("v1", "2026-12-21", "2026-12-25", 1000),
    ]
    const result = await loadReferencePrices(reader(rows), ["v1"], "try")

    expect(result.get("v1")).toEqual({ amount: 700, has_full_history: true })
  })

  it("forgets a dip older than ten days", async () => {
    const rows = [
      { variant_id: "v1", amount: 700, captured_date: "2026-12-14" },
      ...series("v1", "2026-12-15", "2026-12-25", 1000),
    ]
    const result = await loadReferencePrices(reader(rows), ["v1"], "try")

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: true })
  })

  it("keeps each variant's floor separate", async () => {
    const rows = [
      ...series("small", "2026-12-15", "2026-12-25", 500),
      ...series("large", "2026-12-15", "2026-12-25", 900),
    ]
    const result = await loadReferencePrices(reader(rows), ["small", "large"], "try")

    expect(result.get("small")).toEqual({ amount: 500, has_full_history: true })
    expect(result.get("large")).toEqual({ amount: 900, has_full_history: true })
  })

  it("dates a start just after Istanbul midnight to the Istanbul day", async () => {
    // 14 Dec 21:30 UTC is 15 Dec 00:30 in Istanbul: the window is 5–14 Dec,
    // so the 14 Dec dip belongs to it and 4 Dec does not.
    const rows = [
      { variant_id: "v1", amount: 600, captured_date: "2026-12-04" },
      ...series("v1", "2026-12-05", "2026-12-13", 1000),
      { variant_id: "v1", amount: 700, captured_date: "2026-12-14" },
      ...series("v1", "2026-12-15", "2026-12-25", 800),
    ]
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map(),
      new Map([["v1", "2026-12-14T21:30:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 700, has_full_history: true })
  })

  it("ignores a start that has not come yet", async () => {
    const rows = series("v1", "2026-12-15", "2026-12-25", 1000)
    const result = await loadReferencePrices(
      reader(rows),
      ["v1"],
      "try",
      new Map(),
      new Map([["v1", "2026-12-30T07:00:00.000Z"]])
    )

    expect(result.get("v1")).toEqual({ amount: 1000, has_full_history: true })
  })

  it("returns nothing for a variant without tracked prices", async () => {
    const result = await loadReferencePrices(reader([]), ["v1"], "try")

    expect(result.has("v1")).toBe(false)
  })
})
