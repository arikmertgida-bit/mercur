import { z } from "zod";

import { forEachInSequence, STEP } from "../utils/sequential";

export const RouteManifestSchema = z.record(z.string(), z.string());

export type RouteManifest = z.infer<typeof RouteManifestSchema>;

const FETCH_TIMEOUT_MS = 15000;
export const FETCH_RETRIES = 2;

// Fetches the hosted manifest, retrying with a doubling delay. Kept apart from
// manifest.ts, which reads import.meta and so cannot load under Jest.
export async function fetchManifest(url: string, retryDelayMs = 500): Promise<RouteManifest> {
    const attempts = Array.from({ length: FETCH_RETRIES + 1 }, (_, attempt) => attempt);
    const outcome: { manifest?: RouteManifest; error: Error } = {
        error: new Error(`Failed to fetch manifest from ${url}`),
    };

    await forEachInSequence(attempts, async (attempt) => {
        try {
            outcome.manifest = await fetchOnce(url);
            return STEP.stop;
        } catch (error) {
            outcome.error = error instanceof Error ? error : outcome.error;
            if (attempt < FETCH_RETRIES) {
                await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
            }
            return STEP.continue;
        }
    });

    if (outcome.manifest) {
        return outcome.manifest;
    }
    throw outcome.error;
}

async function fetchOnce(url: string): Promise<RouteManifest> {
    const controller = new AbortController();
    // Cleared on failure too: a pending timer would keep the CLI process alive.
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const res = await fetch(url, { signal: controller.signal });

        if (!res.ok) {
            throw new Error(`Request failed with status ${res.status}`);
        }

        return RouteManifestSchema.parse(await res.json());
    } finally {
        clearTimeout(timeout);
    }
}
