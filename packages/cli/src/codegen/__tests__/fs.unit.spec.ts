import { mkdir, mkdtemp, rm, writeFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"

import { forEachInSequence, STEP } from "../../utils/sequential"
import { recursiveReadDir } from "../fs"

// root/
//   a.ts  z.ts
//   one/  b.ts  two/ c.ts  three/ d.ts
//   skip/ e.ts
//   node_modules/ f.ts
const layout = [
  "z.ts",
  "a.ts",
  "one/b.ts",
  "one/two/c.ts",
  "one/two/three/d.ts",
  "skip/e.ts",
  "node_modules/f.ts",
  "one/readme.md",
]

describe("recursiveReadDir", () => {
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "mercur-cli-fs-"))
    await forEachInSequence(layout, async (file) => {
      const full = path.join(root, file)
      await mkdir(path.dirname(full), { recursive: true })
      await writeFile(full, "x")
      return STEP.continue
    })
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  const rel = (files: string[]): string[] =>
    files.map((file) => path.relative(root, file).split(path.sep).join("/"))

  it("returns every file at every depth, sorted", async () => {
    const files = await recursiveReadDir(root)

    const byAbsolutePath = [...layout].sort((a, b) =>
      path.join(root, a) < path.join(root, b) ? -1 : 1
    )
    expect(rel(files)).toEqual(byAbsolutePath)
  })

  it("applies the pathname, path and part filters", async () => {
    const files = await recursiveReadDir(root, {
      pathnameFilter: (file) => file.endsWith(".ts"),
      ignoreFilter: (file) => file === path.join(root, "skip"),
      ignorePartFilter: (part) => part === "node_modules",
    })

    expect(rel(files)).toEqual(["a.ts", "one/b.ts", "one/two/c.ts", "one/two/three/d.ts", "z.ts"])
  })

  it("lists level by level when not sorting", async () => {
    const files = rel(
      await recursiveReadDir(root, {
        sortPathnames: false,
        pathnameFilter: (file) => file.endsWith(".ts"),
      })
    )

    const depth = (file: string): number => file.split("/").length
    expect(files.map(depth)).toEqual([...files.map(depth)].sort((a, b) => a - b))
    expect([...files].sort()).toEqual(
      layout.filter((f) => f.endsWith(".ts")).sort()
    )
  })

  it("rejects when the root directory does not exist", async () => {
    await expect(recursiveReadDir(path.join(root, "missing"))).rejects.toMatchObject({
      code: "ENOENT",
    })
  })
})
