/**
 * Calls `run` for each value, one after another; the next call starts only
 * when the previous one resolved. For writes to one shared record that must
 * not race: order change actions (claim, exchange, return items) all edit the
 * same order change, and category rank moves reorder the same siblings.
 * The first rejection stops the sequence and is carried by the returned
 * promise, for the caller's try/catch.
 */
export const runInSequence = <TValue, TResult>(
  values: readonly TValue[],
  run: (value: TValue) => Promise<TResult>
): Promise<void> =>
  values.reduce<Promise<void>>(
    (previous, value) =>
      previous.then(async () => {
        await run(value)
      }),
    Promise.resolve()
  )
