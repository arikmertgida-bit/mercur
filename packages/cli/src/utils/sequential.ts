// The CLI's copy of forEachInSequence from packages/core/src/utils/sequential.ts.
// It cannot import core: core builds with this CLI (codegen), so the
// dependency would be a cycle. sequential.unit.spec.ts runs one behaviour
// suite against both copies, so they cannot drift apart.

export const STEP = { continue: "continue", stop: "stop" } as const

export type StepOutcome = (typeof STEP)[keyof typeof STEP]

type Next<TState> = { done: true } | { done: false; state: TState }

const DONE: Next<never> = { done: true }

const proceedWith = <TState>(state: TState): Next<TState> => ({ done: false, state })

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

// Runs `run` for each value strictly one after another until one returns
// STEP.stop. The iterator is live: values pushed onto the array while the
// sequence runs are visited too.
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
