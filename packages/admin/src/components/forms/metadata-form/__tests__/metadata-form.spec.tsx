// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import type { JsonRecord } from "@mercurjs/types"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { RouterProvider, createMemoryRouter } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { toastError, toastSuccess } = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  toast: { error: toastError, success: toastSuccess },
}))

import { MetadataForm } from "../metadata-form"

type Callbacks = { onError?: (error: Error) => void }

const rejected: Error[] = []
const onRejection = (reason: Error): void => {
  rejected.push(reason)
}

// Every metadata page hands its mutateAsync to this form. It calls the
// per-call onError and rejects anyway, so before 9h-5 a refused save left an
// unhandled rejection behind through react-hook-form's handleSubmit.
const rejectingMutateAsync = async (
  _params: { metadata?: JsonRecord | null },
  callbacks?: Callbacks
): Promise<void> => {
  const error = new Error("Metadata reddedildi")
  callbacks?.onError?.(error)
  throw error
}

describe("metadata form", () => {
  beforeEach(() => {
    rejected.length = 0
    toastError.mockReset()
    toastSuccess.mockReset()
    process.on("unhandledRejection", onRejection)
  })

  afterEach(() => {
    process.off("unhandledRejection", onRejection)
    cleanup()
  })

  it("shows a refused save once and leaves no unhandled rejection", async () => {
    const router = createMemoryRouter([
      {
        path: "/",
        element: (
          <TooltipProvider>
            <MetadataForm
              metadata={{ color: "red" }}
              hook={rejectingMutateAsync}
              isPending={false}
              isMutating={false}
            />
          </TooltipProvider>
        ),
      },
    ])
    render(<RouterProvider router={router} />)

    fireEvent.click(await screen.findByText("actions.save"))

    await waitFor(() => expect(toastError).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(toastError).toHaveBeenCalledTimes(1)
    expect(toastError).toHaveBeenCalledWith("Metadata reddedildi")
    expect(toastSuccess).not.toHaveBeenCalled()
    expect(rejected).toEqual([])
  })
})
