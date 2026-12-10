import { mkdtemp, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"

import type { Config } from "@/src/schema"
import type { ProjectInfo } from "@/src/utils/get-project-info"

import { forEachInSequence, STEP } from "../../utils/sequential"
import { resolveRegistryItems } from "../utils"

const projectInfo: ProjectInfo = {
  isSrcDir: false,
  aliasPrefix: null,
  packageJson: null,
  medusaConfigFile: null,
  medusaVersion: null,
  mercurVersion: null,
}

const writeProject = async (files: Record<string, string>): Promise<string> => {
  const root = await mkdtemp(path.join(tmpdir(), "mercur-cli-registry-"))
  await writeFile(path.join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: {} }))
  await forEachInSequence(Object.entries(files), async ([name, content]) => {
    await writeFile(path.join(root, name), content)
    return STEP.continue
  })
  return root
}

const configFor = (cwd: string): Config => ({
  aliases: { api: "api", vendor: "vendor", admin: "admin" },
  resolvedPaths: { cwd, api: cwd, vendor: cwd, admin: cwd },
})

const registryWith = (filePath: string) => ({
  name: "test",
  homepage: "https://example.test",
  items: [{ name: "block", files: [{ path: filePath, type: "registry:api" as const }] }],
})

describe("resolveRegistryItems", () => {
  const roots: string[] = []

  afterAll(async () => {
    await forEachInSequence(roots, async (root) => {
      await rm(root, { recursive: true, force: true })
      return STEP.continue
    })
  })

  it("adds every file a block imports, at any depth, and their packages", async () => {
    const root = await writeProject({
      "a.ts": 'import { b } from "./b"\nexport const a = b\n',
      "b.ts": 'import { c } from "./c"\nexport const b = c\n',
      "c.ts": 'import { z } from "zod"\nexport const c = z\n',
    })
    roots.push(root)

    const registry = await resolveRegistryItems(registryWith("a.ts"), configFor(root), projectInfo)

    const [item] = registry.items
    expect([...new Set(item.files.map((f) => f.path))].sort()).toEqual(["a.ts", "b.ts", "c.ts"])
    expect(item.dependencies).toContain("zod")
  })

  it("finishes when two files import each other", async () => {
    const root = await writeProject({
      "a.ts": 'import { b } from "./b"\nexport const a = 1\nexport const useB = () => b\n',
      "b.ts": 'import { a } from "./a"\nexport const b = 2\nexport const useA = () => a\n',
    })
    roots.push(root)

    const registry = await resolveRegistryItems(registryWith("a.ts"), configFor(root), projectInfo)

    expect([...new Set(registry.items[0].files.map((f) => f.path))].sort()).toEqual([
      "a.ts",
      "b.ts",
    ])
  }, 5000)
})
