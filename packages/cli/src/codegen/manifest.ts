import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { fetchManifest, RouteManifestSchema, type RouteManifest } from "./manifest-fetch";

export type { RouteManifest };

const DEFAULT_MANIFEST_URL =
    "https://raw.githubusercontent.com/mercurjs/mercur/canary/packages/cli/routes-manifest.json";

function cacheFilePath(url: string): string {
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    return path.join(os.tmpdir(), `mercur-routes-manifest-${hash}.json`);
}

/**
 * The package ships its own `routes-manifest.json` next to `dist/` (generated
 * at build time from the local `packages/core` route source and included in
 * the published `files`). Inside this monorepo — or any install that has that
 * file — it's always at least as fresh as the hosted one, so prefer it and
 * skip the network entirely.
 */
function bundledManifestPath(): string {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return path.join(here, "..", "routes-manifest.json");
}

async function readManifestFile(filePath: string): Promise<RouteManifest | null> {
    try {
        return RouteManifestSchema.parse(JSON.parse(await fs.readFile(filePath, "utf-8")));
    } catch {
        return null;
    }
}

/**
 * Resolve the baseline Medusa + Mercur core route map. Prefers the manifest
 * bundled with this package (always available inside the monorepo and in any
 * npm install); falls back to the hosted manifest — with a couple of retries
 * — for older installs that predate the bundled copy, then to the last
 * successful fetch cached on disk.
 */
export async function loadBaselineRoutes(): Promise<RouteManifest> {
    const bundled = await readManifestFile(bundledManifestPath());
    if (bundled) {
        return bundled;
    }

    const url = process.env.MERCUR_ROUTES_MANIFEST_URL ?? DEFAULT_MANIFEST_URL;
    const cachePath = cacheFilePath(url);

    try {
        const manifest = await fetchManifest(url);
        await fs.writeFile(cachePath, JSON.stringify(manifest), "utf-8").catch(() => {});
        return manifest;
    } catch {
        const cached = await readManifestFile(cachePath);
        if (cached) {
            return cached;
        }
        throw new Error(
            `Failed to fetch the routes manifest from ${url} and no cached copy is available. ` +
                `Connect to the network and re-run codegen.`
        );
    }
}
