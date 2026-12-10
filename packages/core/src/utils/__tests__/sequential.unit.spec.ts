import v8 from "node:v8"
import vm from "node:vm"

import {
  forEachInSequence,
  mapWithConcurrency,
  pollUntil,
  STEP,
  StepOutcome,
  walkKeysetPages,
  walkPages,
} from "../sequential"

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

describe("walkKeysetPages", () => {
  const ROWS = ["a", "b", "c", "d", "e"].map((id) => ({ id }))

  it("asks for each page after the last id of the previous page, so a deep page costs the same as the first", async () => {
    const cursors: (string | null)[] = []
    const seen: string[] = []
    await walkKeysetPages(
      2,
      async (afterId) => {
        cursors.push(afterId)
        return ROWS.filter((row) => afterId === null || row.id > afterId).slice(0, 2)
      },
      async (rows) => {
        seen.push(...rows.map((row) => row.id))
        return STEP.continue
      }
    )
    expect(cursors).toEqual([null, "b", "d"])
    expect(seen).toEqual(["a", "b", "c", "d", "e"])
  })

  it("does not ask again after an empty or full-then-empty page", async () => {
    const cursors: (string | null)[] = []
    await walkKeysetPages(
      5,
      async (afterId) => {
        cursors.push(afterId)
        return afterId === null ? ROWS : []
      },
      async () => STEP.continue
    )
    expect(cursors).toEqual([null, "e"])
  })

  it("stops when the page handler says so", async () => {
    const cursors: (string | null)[] = []
    await walkKeysetPages(
      1,
      async (afterId) => {
        cursors.push(afterId)
        return [ROWS[0]]
      },
      async () => STEP.stop
    )
    expect(cursors).toEqual([null])
  })

  it("starts after a given id, so a walk interrupted earlier can resume where it stopped", async () => {
    const cursors: (string | null)[] = []
    await walkKeysetPages(
      2,
      async (afterId) => {
        cursors.push(afterId)
        return ROWS.filter((row) => afterId === null || row.id > afterId).slice(0, 2)
      },
      async () => STEP.continue,
      "c"
    )
    expect(cursors).toEqual(["c", "e"])
  })
})

type Row = { id: string }

const rowsAfter = (total: number, pageSize: number) =>
  async (afterId: string | null): Promise<Row[]> => {
    const start = afterId === null ? 0 : Number(afterId) + 1
    const end = Math.min(start + pageSize, total)
    return Array.from({ length: Math.max(end - start, 0) }, (_, i) => ({ id: String(start + i).padStart(8, "0") }))
  }

const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

// gc() is not exposed to Jest workers; the flag can still be switched on at
// runtime and the function read from a fresh context.
const collectGarbage = (): void => {
  v8.setFlagsFromString("--expose-gc")
  const gc: unknown = vm.runInNewContext("gc")
  if (typeof gc !== "function") {
    throw new Error("gc is not available")
  }
  gc()
}

describe("sequential helpers: errors", () => {
  const boom = new Error("boom")

  it.each([
    ["walkKeysetPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkKeysetPages(1, fetchPage, onPage)],
    ["walkPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkPages(1, (offset) => fetchPage(offset === 0 ? null : String(offset - 1)), onPage)],
  ])("%s carries a fetchPage rejection out as is and asks for no further page", async (_name, walk) => {
    const asked: (string | null)[] = []
    const pages = rowsAfter(10, 1)
    const outcome = walk(
      async (cursor) => {
        asked.push(cursor)
        if (asked.length === 2) {
          throw boom
        }
        return pages(cursor)
      },
      async () => STEP.continue
    )
    await expect(outcome).rejects.toBe(boom)
    expect(asked).toHaveLength(2)
  })

  it.each([
    ["walkKeysetPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkKeysetPages(1, fetchPage, onPage)],
    ["walkPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkPages(1, (offset) => fetchPage(offset === 0 ? null : String(offset - 1)), onPage)],
  ])("%s carries an onPage rejection out as is and asks for no further page", async (_name, walk) => {
    const asked: (string | null)[] = []
    const pages = rowsAfter(10, 1)
    const outcome = walk(
      async (cursor) => {
        asked.push(cursor)
        return pages(cursor)
      },
      async () => {
        throw boom
      }
    )
    await expect(outcome).rejects.toBe(boom)
    expect(asked).toHaveLength(1)
  })

  it("turns a synchronous throw of fetchPage or onPage into a rejection, never a throw at the call", async () => {
    const throwingFetch = (): Promise<Row[]> => {
      throw boom
    }
    const throwingOnPage = (): Promise<StepOutcome> => {
      throw boom
    }
    const fetchOne = rowsAfter(1, 1)

    let keysetFetch: Promise<void> | undefined
    expect(() => {
      keysetFetch = walkKeysetPages(1, throwingFetch, async () => STEP.continue)
    }).not.toThrow()
    await expect(keysetFetch).rejects.toBe(boom)

    let keysetOnPage: Promise<void> | undefined
    expect(() => {
      keysetOnPage = walkKeysetPages(1, fetchOne, throwingOnPage)
    }).not.toThrow()
    await expect(keysetOnPage).rejects.toBe(boom)

    let offsetFetch: Promise<void> | undefined
    expect(() => {
      offsetFetch = walkPages(1, throwingFetch, async () => STEP.continue)
    }).not.toThrow()
    await expect(offsetFetch).rejects.toBe(boom)

    let sequence: Promise<void> | undefined
    expect(() => {
      sequence = forEachInSequence([1], throwingOnPage)
    }).not.toThrow()
    await expect(sequence).rejects.toBe(boom)
  })

  it("forEachInSequence runs nothing after a rejection", async () => {
    const ran: number[] = []
    await expect(
      forEachInSequence([1, 2, 3], async (value) => {
        ran.push(value)
        if (value === 2) {
          throw boom
        }
        return STEP.continue
      })
    ).rejects.toBe(boom)
    expect(ran).toEqual([1, 2])
  })
})

describe("sequential helpers: short pages and stop", () => {
  it("walkKeysetPages stops after a short page without asking again", async () => {
    const asked: (string | null)[] = []
    const pages = rowsAfter(5, 2)
    await walkKeysetPages(
      2,
      async (cursor) => {
        asked.push(cursor)
        return pages(cursor)
      },
      async () => STEP.continue
    )
    expect(asked).toEqual([null, "00000001", "00000003"])
  })

  it("walkPages does not ask again after an empty first page and never calls onPage for it", async () => {
    const offsets: number[] = []
    const onPage = jest.fn(async (): Promise<StepOutcome> => STEP.continue)
    await walkPages(
      3,
      async (offset) => {
        offsets.push(offset)
        return []
      },
      onPage
    )
    expect(offsets).toEqual([0])
    expect(onPage).not.toHaveBeenCalled()
  })

  it("STEP.stop on a full page ends the walk before the next page is asked for", async () => {
    const asked: (string | null)[] = []
    const pages = rowsAfter(100, 2)
    let handled = 0
    await walkKeysetPages(
      2,
      async (cursor) => {
        asked.push(cursor)
        return pages(cursor)
      },
      async () => {
        handled += 1
        return handled === 3 ? STEP.stop : STEP.continue
      }
    )
    expect(asked).toEqual([null, "00000001", "00000003"])
  })
})

describe("sequential helpers: memory and depth", () => {
  it.each([
    ["walkKeysetPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkKeysetPages(2, fetchPage, onPage)],
    ["walkPages", (fetchPage: (cursor: string | null) => Promise<Row[]>, onPage: (rows: Row[]) => Promise<StepOutcome>) =>
      walkPages(2, (offset) => fetchPage(offset === 0 ? null : String(offset - 1)), onPage)],
  ])("%s does not keep an earlier page alive while a later one is handled", async (_name, walk) => {
    const pages = rowsAfter(20, 2)
    let firstPage: WeakRef<Row[]> | undefined
    let collectedByPage5: boolean | undefined
    let fetched = 0

    await walk(
      async (cursor) => {
        fetched += 1
        if (fetched === 5) {
          await nextMacrotask()
          collectGarbage()
          collectedByPage5 = firstPage?.deref() === undefined
        }
        const rows = await pages(cursor)
        if (fetched === 1) {
          firstPage = new WeakRef(rows)
        }
        return rows
      },
      async () => STEP.continue
    )

    expect(firstPage).toBeDefined()
    expect(collectedByPage5).toBe(true)
  })

  it("forEachInSequence does not keep a finished run's result alive", async () => {
    let firstResult: WeakRef<number[]> | undefined
    let collectedByFifth: boolean | undefined

    await forEachInSequence([1, 2, 3, 4, 5, 6], async (value) => {
      if (value === 1) {
        firstResult = new WeakRef(Array.from({ length: 1000 }, (_, i) => i))
      }
      if (value === 5) {
        await nextMacrotask()
        collectGarbage()
        collectedByFifth = firstResult?.deref() === undefined
      }
      return STEP.continue
    })

    expect(collectedByFifth).toBe(true)
  })

  it("walks 20,000 keyset pages, offset pages and values without overflowing the stack", async () => {
    const total = 20_000
    let keysetRows = 0
    await walkKeysetPages(1, rowsAfter(total, 1), async (rows) => {
      keysetRows += rows.length
      return STEP.continue
    })
    expect(keysetRows).toBe(total)

    let offsetRows = 0
    const offsetPages = rowsAfter(total, 1)
    await walkPages(1, (offset) => offsetPages(offset === 0 ? null : String(offset - 1)), async (rows) => {
      offsetRows += rows.length
      return STEP.continue
    })
    expect(offsetRows).toBe(total)

    let runs = 0
    await forEachInSequence(Array.from({ length: total }, (_, i) => i), async () => {
      runs += 1
      return STEP.continue
    })
    expect(runs).toBe(total)
  })
})

describe("forEachInSequence: values", () => {
  it("runs undefined values too instead of stopping at the first one", async () => {
    const seen: (number | undefined)[] = []
    await forEachInSequence([1, undefined, 3], async (value) => {
      seen.push(value)
      return STEP.continue
    })
    expect(seen).toEqual([1, undefined, 3])
  })

  it("passes each value's index", async () => {
    const indexes: number[] = []
    await forEachInSequence(["a", "b", "c"], async (_value, index) => {
      indexes.push(index)
      return STEP.continue
    })
    expect(indexes).toEqual([0, 1, 2])
  })

  it("resolves without a call for an empty list", async () => {
    const run = jest.fn(async (): Promise<StepOutcome> => STEP.continue)
    await forEachInSequence([], run)
    expect(run).not.toHaveBeenCalled()
  })
})

describe("mapWithConcurrency", () => {
  const deferred = (): { promise: Promise<void>; release: () => void } => {
    let release = (): void => undefined
    const promise = new Promise<void>((resolve) => {
      release = resolve
    })
    return { promise, release }
  }

  it("keeps the results in the order of the values, whatever order the calls finish in", async () => {
    const results = await mapWithConcurrency([30, 10, 20, 0], 2, async (delay, index) => {
      await new Promise((resolve) => setTimeout(resolve, delay))
      return `${index}:${delay}`
    })
    expect(results).toEqual(["0:30", "1:10", "2:20", "3:0"])
  })

  it("never has more than `limit` calls in flight and starts the next one as soon as one finishes", async () => {
    const gates = Array.from({ length: 6 }, deferred)
    const started: number[] = []
    let inFlight = 0
    let peak = 0
    const outcome = mapWithConcurrency(gates, 2, async (gate, index) => {
      started.push(index)
      inFlight += 1
      peak = Math.max(peak, inFlight)
      await gate.promise
      inFlight -= 1
      return index
    })

    await nextMacrotask()
    expect(started).toEqual([0, 1])
    gates[1]?.release()
    await nextMacrotask()
    expect(started).toEqual([0, 1, 2])
    gates.forEach((gate) => gate.release())

    await expect(outcome).resolves.toEqual([0, 1, 2, 3, 4, 5])
    expect(peak).toBe(2)
  })

  it("rejects with the first error and starts no new call after it", async () => {
    const boom = new Error("boom")
    const started: number[] = []
    await expect(
      mapWithConcurrency([0, 1, 2, 3, 4, 5], 2, async (value) => {
        started.push(value)
        if (value === 1) {
          throw boom
        }
        await nextMacrotask()
        return value
      })
    ).rejects.toBe(boom)
    await nextMacrotask()
    expect(started).toEqual([0, 1])
  })

  it("resolves to an empty list for no values and refuses a limit below 1", async () => {
    await expect(mapWithConcurrency([], 3, async () => 1)).resolves.toEqual([])
    await expect(mapWithConcurrency([1], 0, async () => 1)).rejects.toThrow(RangeError)
    await expect(mapWithConcurrency([1], 1.5, async () => 1)).rejects.toThrow(RangeError)
  })
})

describe("pollUntil", () => {
  it("retries until the attempt resolves to a value, waiting between attempts", async () => {
    const startedAt: number[] = []
    const result = await pollUntil(
      async () => {
        startedAt.push(Date.now())
        return startedAt.length === 3 ? "ready" : undefined
      },
      { timeoutMs: 5000, intervalMs: 20 }
    )
    expect(result).toBe("ready")
    expect(startedAt).toHaveLength(3)
    expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(15)
    expect(startedAt[2] - startedAt[1]).toBeGreaterThanOrEqual(15)
  })

  it("resolves undefined once the time is up, after at least one attempt", async () => {
    let attempts = 0
    const startedAt = Date.now()
    const result = await pollUntil(
      async () => {
        attempts += 1
        return undefined
      },
      { timeoutMs: 60, intervalMs: 10 }
    )
    expect(result).toBeUndefined()
    expect(attempts).toBeGreaterThan(1)
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(60)
    expect(Date.now() - startedAt).toBeLessThan(1000)

    let once = 0
    await pollUntil(
      async () => {
        once += 1
        return undefined
      },
      { timeoutMs: 0, intervalMs: 10 }
    )
    expect(once).toBe(1)
  })

  it("keeps falsy results other than undefined", async () => {
    await expect(pollUntil(async () => false, { timeoutMs: 100, intervalMs: 10 })).resolves.toBe(false)
    await expect(pollUntil(async () => 0, { timeoutMs: 100, intervalMs: 10 })).resolves.toBe(0)
  })

  it("carries a rejection of the attempt to the caller and stops", async () => {
    const failure = new Error("down")
    let attempts = 0
    await expect(
      pollUntil(
        async () => {
          attempts += 1
          throw failure
        },
        { timeoutMs: 1000, intervalMs: 10 }
      )
    ).rejects.toBe(failure)
    expect(attempts).toBe(1)
  })

  it("polls 20,000 times without growing the stack", async () => {
    let attempts = 0
    const result = await pollUntil(
      async () => {
        attempts += 1
        return attempts === 20000 ? attempts : undefined
      },
      { timeoutMs: 60000, intervalMs: 0 }
    )
    expect(result).toBe(20000)
  })
})
