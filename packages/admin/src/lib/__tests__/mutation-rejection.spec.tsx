// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useForm } from "react-hook-form"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { KeyboundForm } from "../../components/utilities/keybound-form"

const rejected: Error[] = []
const onRejection = (reason: Error): void => {
  rejected.push(reason)
}

const SaveForm = ({ onError }: { onError: (error: Error) => void }) => {
  const form = useForm({ defaultValues: { amount: -5 } })
  const { mutate } = useMutation({
    mutationFn: async (_amount: number): Promise<void> => {
      throw new Error("Tutar 0'dan büyük olmalı")
    },
  })

  const handleSubmit = form.handleSubmit(({ amount }) => {
    mutate(amount, { onError })
  })

  return (
    <KeyboundForm onSubmit={handleSubmit}>
      <button type="submit">save</button>
    </KeyboundForm>
  )
}

// The rule the unhandled-mutation-rejection lock enforces: before 9h-4 this
// form awaited mutateAsync(amount, { onError }), showed the error and still
// left the rejection unhandled through react-hook-form's handleSubmit.
describe("a rejected save with its own onError", () => {
  beforeEach(() => {
    rejected.length = 0
    process.on("unhandledRejection", onRejection)
  })

  afterEach(() => {
    process.off("unhandledRejection", onRejection)
    cleanup()
  })

  it("shows the error once and leaves no unhandled rejection", async () => {
    const onError = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SaveForm onError={onError} />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByText("save"))

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(rejected).toEqual([])
  })
})
