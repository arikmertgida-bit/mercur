import { pollUntil } from "@mercurjs/core/utils/sequential"

const EVENTUALLY_TIMEOUT_MS = 15000
const EVENTUALLY_INTERVAL_MS = 250

// Retries `assertion` until it passes, for state written by an event
// subscriber after the request returned. When the time is up the assertion
// runs once more, so a failure reports its own error.
export const eventually = async (assertion: () => Promise<void>): Promise<void> => {
    const passed = await pollUntil(
        async () => {
            try {
                await assertion()
                return true
            } catch {
                return undefined
            }
        },
        { timeoutMs: EVENTUALLY_TIMEOUT_MS, intervalMs: EVENTUALLY_INTERVAL_MS }
    )
    if (!passed) {
        await assertion()
    }
}
