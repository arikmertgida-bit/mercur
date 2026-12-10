export const STEP = { continue: "continue", stop: "stop" } as const

export type StepOutcome = (typeof STEP)[keyof typeof STEP]

type Next<TState> = { done: true } | { done: false; state: TState }

const DONE: Next<never> = { done: true }

const proceedWith = <TState>(state: TState): Next<TState> => ({ done: false, state })

// Runs `step` on `start`, then on each state the previous step resolved to,
// strictly one at a time, until a step resolves DONE. The first rejection (or
// synchronous throw) ends the run and rejects the returned promise.
//
// Neither a loop with await nor `return recurse()` in an async function: each
// step settles its own promise and starts the next one, so a long run holds
// only the current step — no frame and no chain of pending promises per step.
function repeatInSequence<TState>(
  start: TState,
  step: (state: TState) => Promise<Next<TState>>
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const runStep = async (state: TState): Promise<Next<TState>> => step(state)
    const advance = (state: TState): void => {
      runStep(state).then((next) => {
        if (next.done) {
          resolve()
          return
        }
        advance(next.state)
      }, reject)
    }
    advance(start)
  })
}

// Runs `run` for each value strictly one after another (the next starts once
// the previous resolved) until one returns STEP.stop. For work that must not
// overlap, e.g. calls to a service that runs one inference at a time, or steps
// whose order is part of the result.
export function forEachInSequence<TValue>(
  values: readonly TValue[],
  run: (value: TValue, index: number) => Promise<StepOutcome>
): Promise<void> {
  return repeatInSequence(values.entries(), async (entries) => {
    const entry = entries.next()
    if (entry.done) {
      return DONE
    }
    const [index, value] = entry.value
    return (await run(value, index)) === STEP.stop ? DONE : proceedWith(entries)
  })
}

// Walks offset pages one at a time until a short page or STEP.stop. Only for
// sources that cannot filter by id (a Meilisearch document listing); database
// tables use walkKeysetPages.
export function walkPages<TItem>(
  pageSize: number,
  fetchPage: (offset: number) => Promise<TItem[]>,
  onPage: (items: TItem[]) => Promise<StepOutcome>
): Promise<void> {
  return repeatInSequence(0, async (offset) => {
    const items = await fetchPage(offset)
    if (!items.length) {
      return DONE
    }
    if ((await onPage(items)) === STEP.stop || items.length < pageSize) {
      return DONE
    }
    return proceedWith(offset + pageSize)
  })
}

// Walks id-ordered pages one at a time: each page is asked for "after the last
// id seen" instead of an offset, so page n costs what page 1 costs on a large
// table (an offset makes the database read and drop every earlier row first).
// fetchPage must filter id > afterId and order by id ascending. A page is
// dropped once its step resolves, so a deep walk keeps one page alive.
// `startAfter` resumes a walk that stopped at that id in an earlier run.
export function walkKeysetPages<TItem extends { id: string }>(
  pageSize: number,
  fetchPage: (afterId: string | null) => Promise<TItem[]>,
  onPage: (items: TItem[]) => Promise<StepOutcome>,
  startAfter: string | null = null
): Promise<void> {
  return repeatInSequence(startAfter, async (afterId) => {
    const items = await fetchPage(afterId)
    const last = items[items.length - 1]
    if (!last) {
      return DONE
    }
    if ((await onPage(items)) === STEP.stop || items.length < pageSize) {
      return DONE
    }
    return proceedWith<string | null>(last.id)
  })
}

// Calls `run` for every value with at most `limit` calls in flight, and
// resolves to the results in the order of `values`. For independent reads
// that may overlap but must not all start at once (each holds a database
// connection). The first rejection rejects the result; calls already running
// finish, no new call starts.
export function mapWithConcurrency<TValue, TResult>(
  values: readonly TValue[],
  limit: number,
  run: (value: TValue, index: number) => Promise<TResult>
): Promise<TResult[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    return Promise.reject(new RangeError(`concurrency limit must be a positive integer, got ${limit}`))
  }
  const results: TResult[] = new Array<TResult>(values.length)
  const entries = values.entries()
  let failed = false
  const worker = (): Promise<void> =>
    repeatInSequence(entries, async (shared) => {
      const entry = failed ? undefined : shared.next()
      if (!entry || entry.done) {
        return DONE
      }
      const [index, value] = entry.value
      try {
        results[index] = await run(value, index)
      } catch (error) {
        failed = true
        throw error
      }
      return proceedWith(shared)
    })
  const workers = Array.from({ length: Math.min(limit, values.length) }, worker)
  return Promise.all(workers).then(() => results)
}

export interface PollOptions {
  timeoutMs: number
  intervalMs: number
}

const pause = (ms: number): Promise<void> =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve()

// Calls `attempt` until it resolves to a value other than undefined, waiting
// `intervalMs` between attempts, and resolves to that value. Once `timeoutMs`
// has passed it resolves undefined; the first attempt always runs. A rejected
// attempt ends the polling and rejects the result. For waiting on work that
// lands asynchronously (a server coming up, an event subscriber's write).
export function pollUntil<TResult>(
  attempt: () => Promise<TResult | undefined>,
  options: PollOptions
): Promise<TResult | undefined> {
  const deadline = Date.now() + options.timeoutMs
  let result: TResult | undefined
  return repeatInSequence(0, async (attempts) => {
    result = await attempt()
    if (result !== undefined || Date.now() >= deadline) {
      return DONE
    }
    await pause(options.intervalMs)
    return proceedWith(attempts + 1)
  }).then(() => result)
}
