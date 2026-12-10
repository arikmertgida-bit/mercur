import * as core from "../../../../core/src/utils/sequential"
import * as cli from "../sequential"

// The CLI keeps its own copy because core depends on the CLI. One suite runs
// against both, so a change to either copy that alters behaviour fails here.
describe.each([
  ["cli", cli],
  ["core", core],
])("forEachInSequence (%s)", (_name, { forEachInSequence, STEP }) => {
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

  it("rejects with the same error and runs nothing after it", async () => {
    const error = new Error("boom")
    const seen: number[] = []
    await expect(
      forEachInSequence([1, 2, 3], async (value) => {
        seen.push(value)
        if (value === 2) {
          throw error
        }
        return STEP.continue
      })
    ).rejects.toBe(error)
    expect(seen).toEqual([1, 2])
  })

  it("turns a synchronous throw into a rejection", async () => {
    const run = (): Promise<"continue"> => {
      throw new Error("sync")
    }
    const result = forEachInSequence([1], run)
    await expect(result).rejects.toThrow("sync")
  })

  it("runs undefined values and passes each index", async () => {
    const seen: [string | undefined, number][] = []
    await forEachInSequence(["a", undefined, "c"], async (value, index) => {
      seen.push([value, index])
      return STEP.continue
    })
    expect(seen).toEqual([
      ["a", 0],
      [undefined, 1],
      ["c", 2],
    ])
  })

  it("resolves without a call for an empty list", async () => {
    const run = jest.fn(async () => STEP.continue)
    await forEachInSequence([], run)
    expect(run).not.toHaveBeenCalled()
  })

  it("visits values pushed onto the array while it runs", async () => {
    const values = [1]
    const seen: number[] = []
    await forEachInSequence(values, async (value) => {
      seen.push(value)
      if (value < 3) {
        values.push(value + 1)
      }
      return STEP.continue
    })
    expect(seen).toEqual([1, 2, 3])
  })

  it("runs 20,000 values without overflowing the stack", async () => {
    const values = Array.from({ length: 20_000 }, (_, i) => i)
    let count = 0
    await forEachInSequence(values, async () => {
      count += 1
      return STEP.continue
    })
    expect(count).toBe(20_000)
  })
})
