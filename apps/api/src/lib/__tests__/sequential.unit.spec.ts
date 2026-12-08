import { forEachInSequence, STEP, walkPages } from "../sequential"

describe("forEachInSequence", () => {
  it("starts each call only after the previous one resolved and stops on STEP.stop", async () => {
    const events: string[] = []
    await forEachInSequence([1, 2, 3, 4], async (value) => {
      events.push(`start ${value}`)
      await new Promise((resolve) => setTimeout(resolve, 5 - value))
      events.push(`end ${value}`)
      return value === 3 ? STEP.stop : STEP.continue
    })
    expect(events).toEqual(["start 1", "end 1", "start 2", "end 2", "start 3", "end 3"])
  })

  it("carries the first rejection to the caller", async () => {
    await expect(
      forEachInSequence([1, 2], async (value) => {
        if (value === 1) {
          throw new Error("boom")
        }
        return STEP.continue
      })
    ).rejects.toThrow("boom")
  })
})

describe("walkPages", () => {
  it("walks offsets until a short page", async () => {
    const offsets: number[] = []
    const seen: number[] = []
    await walkPages(
      2,
      async (offset) => {
        offsets.push(offset)
        return [10, 11, 12, 13, 14].slice(offset, offset + 2)
      },
      async (items) => {
        seen.push(...items)
        return STEP.continue
      }
    )
    expect(offsets).toEqual([0, 2, 4])
    expect(seen).toEqual([10, 11, 12, 13, 14])
  })

  it("stops when the page handler says so", async () => {
    const offsets: number[] = []
    await walkPages(
      1,
      async (offset) => {
        offsets.push(offset)
        return [offset]
      },
      async () => STEP.stop
    )
    expect(offsets).toEqual([0])
  })
})
