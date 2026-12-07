import { describe, expect, it, vi } from "vitest"

import { runInSequence } from "../run-in-sequence"

describe("runInSequence", () => {
  it("starts each call after the previous one resolved", async () => {
    const events: string[] = []
    const run = vi.fn(async (id: string): Promise<string> => {
      events.push(`start ${id}`)
      await Promise.resolve()
      events.push(`end ${id}`)
      return id
    })

    await runInSequence(["a", "b"], run)

    expect(events).toEqual(["start a", "end a", "start b", "end b"])
  })

  it("stops at the first rejection and hands it to the caller", async () => {
    const run = vi.fn(async (id: string): Promise<string> => {
      if (id === "b") {
        throw new Error("refused b")
      }
      return id
    })

    await expect(runInSequence(["a", "b", "c"], run)).rejects.toThrow(
      "refused b"
    )
    expect(run.mock.calls.map(([id]) => id)).toEqual(["a", "b"])
  })
})
