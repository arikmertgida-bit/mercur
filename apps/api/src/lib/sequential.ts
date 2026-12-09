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

// Walks offset pages one at a time until a short page or STEP.stop. Only for
// sources that cannot filter by id (a Meilisearch document listing); database
// tables use walkKeysetPages.
export async function walkPages<TItem>(
  pageSize: number,
  fetchPage: (offset: number) => Promise<TItem[]>,
  onPage: (items: TItem[]) => Promise<StepOutcome>
): Promise<void> {
  for (let offset = 0; ; offset += pageSize) {
    const items = await fetchPage(offset)
    if (!items.length) {
      return
    }
    if ((await onPage(items)) === STEP.stop || items.length < pageSize) {
      return
    }
  }
}

// Walks id-ordered pages one at a time: each page is asked for "after the last
// id seen" instead of an offset, so page n costs what page 1 costs on a large
// table (an offset makes the database read and drop every earlier row first).
// fetchPage must filter id > afterId and order by id ascending. A loop, not
// recursion: a suspended recursive call would keep every earlier page alive.
// `startAfter` resumes a walk that stopped at that id in an earlier run.
export async function walkKeysetPages<TItem extends { id: string }>(
  pageSize: number,
  fetchPage: (afterId: string | null) => Promise<TItem[]>,
  onPage: (items: TItem[]) => Promise<StepOutcome>,
  startAfter: string | null = null
): Promise<void> {
  let afterId: string | null = startAfter
  for (;;) {
    const items = await fetchPage(afterId)
    const last = items[items.length - 1]
    if (!last) {
      return
    }
    if ((await onPage(items)) === STEP.stop || items.length < pageSize) {
      return
    }
    afterId = last.id
  }
}
