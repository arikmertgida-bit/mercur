import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"

import type { Config } from "../../schema"

jest.mock("../spinner", () => {
  const handle = { start: () => handle, succeed: () => handle, stop: () => handle, info: () => handle }
  return { spinner: () => handle }
})
jest.mock("../get-project-info", () => ({
  getProjectInfo: async () => ({ isSrcDir: false, aliasPrefix: null }),
}))
jest.mock("prompts", () => jest.fn())

// Imported after the mocks: the real spinner pulls in an ESM-only package.
import prompts from "prompts"
import { updateFiles } from "../update-files"

const promptsMock = prompts as unknown as jest.Mock

describe("updateFiles", () => {
  let root: string
  let config: Config

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mercur-cli-update-"))
    const api = path.join(root, "api")
    await mkdir(path.join(api, "lib"), { recursive: true })
    await writeFile(path.join(api, "lib", "same.ts"), "export const same = 1\n")
    await writeFile(path.join(api, "lib", "changed.ts"), "export const changed = 1\n")
    config = {
      aliases: { api: "@acme/api", vendor: "@acme/vendor", admin: "@acme/admin" },
      resolvedPaths: { cwd: root, api, vendor: path.join(root, "vendor"), admin: path.join(root, "admin") },
    }
    promptsMock.mockReset()
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  const files = [
    { path: "block/lib/new-b.ts", type: "registry:api" as const, content: "export const b = 2\n" },
    { path: "block/lib/same.ts", type: "registry:api" as const, content: "export const same = 1\n" },
    { path: "block/lib/new-a.ts", type: "registry:api" as const, content: "export const a = 1\n" },
    { path: "block/lib/changed.ts", type: "registry:api" as const, content: "export const changed = 2\n" },
  ]

  const rel = (...parts: string[]): string => path.join("api", ...parts)

  it("creates new files in the given order and rewrites every existing one when overwriting", async () => {
    const result = await updateFiles(files, config, { overwrite: true, silent: true })

    expect(result.filesCreated).toEqual([rel("lib", "new-b.ts"), rel("lib", "new-a.ts")])
    expect(result.filesSkipped).toEqual([])
    expect(result.filesUpdated).toEqual([rel("lib", "same.ts"), rel("lib", "changed.ts")])
    expect(await readFile(path.join(root, "api", "lib", "changed.ts"), "utf-8")).toBe(
      "export const changed = 2\n"
    )
    expect(promptsMock).not.toHaveBeenCalled()
  })

  it("skips identical files, asks before overwriting a changed one and keeps it when declined", async () => {
    promptsMock.mockResolvedValue({ overwrite: false })

    const result = await updateFiles(files, config, { silent: true })

    expect(promptsMock).toHaveBeenCalledTimes(1)
    expect(result.filesCreated).toEqual([rel("lib", "new-b.ts"), rel("lib", "new-a.ts")])
    expect(result.filesSkipped).toEqual([rel("lib", "same.ts")])
    expect(result.filesDeclined).toEqual([rel("lib", "changed.ts")])
    expect(await readFile(path.join(root, "api", "lib", "changed.ts"), "utf-8")).toBe(
      "export const changed = 1\n"
    )
  })

  it("stops at a file without content", async () => {
    await expect(
      updateFiles(
        [files[0], { path: "block/lib/empty.ts", type: "registry:api" as const }, files[2]],
        config,
        { silent: true }
      )
    ).rejects.toThrow("has no content to write")
  })
})
