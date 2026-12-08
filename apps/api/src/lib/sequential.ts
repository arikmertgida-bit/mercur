export const STEP = { continue: "continue", stop: "stop" } as const

export type StepOutcome = (typeof STEP)[keyof typeof STEP]

// Runs `run` for each value strictly one after another (the next starts once
// the previous resolved) until one returns STEP.stop. For work that must not
// overlap, e.g. calls to a service that runs one inference at a time.
export async function forEachInSequence<TValue>(
  values: readonly TValue[],
  run: (value: TValue, index: number) => Promise<StepOutcome>,
  index = 0
): Promise<void> {
  const value = values[index]
  if (index >= values.length || value === undefined) {
    return
  }
  if ((await run(value, index)) === STEP.stop) {
    return
  }
  return forEachInSequence(values, run, index + 1)
}

// Walks offset pages one at a time until a short page or STEP.stop.
export async function walkPages<TItem>(
  pageSize: number,
  fetchPage: (offset: number) => Promise<TItem[]>,
  onPage: (items: TItem[]) => Promise<StepOutcome>,
  offset = 0
): Promise<void> {
  const items = await fetchPage(offset)
  if (!items.length) {
    return
  }
  if ((await onPage(items)) === STEP.stop || items.length < pageSize) {
    return
  }
  return walkPages(pageSize, fetchPage, onPage, offset + pageSize)
}
