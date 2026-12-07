/**
 * Calls `run` for each value, one after another; the next call starts only
 * when the previous one resolved. Order change actions (claim, exchange,
 * return items) all edit the same order change, so they must not race.
 * The first rejection stops the sequence and is carried by the returned
 * promise, for the caller's try/catch.
 */
export const runInSequence = <TValue, TResult>(
  values: TValue[],
  run: (value: TValue) => Promise<TResult>
): Promise<void> =>
  values.reduce<Promise<void>>(
    (previous, value) =>
      previous.then(async () => {
        await run(value)
      }),
    Promise.resolve()
  )
