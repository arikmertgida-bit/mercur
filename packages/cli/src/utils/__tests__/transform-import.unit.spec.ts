import { readdir } from "fs/promises"
import { tmpdir } from "os"

import type { Config } from "../../schema"
import { transformImports } from "../transform-import"

const config: Config = {
  aliases: { api: "@acme/api", vendor: "@acme/vendor", admin: "@acme/admin" },
  resolvedPaths: { cwd: "/p", api: "/p/api", vendor: "/p/vendor", admin: "/p/admin" },
}

const transformDirs = async (): Promise<string[]> =>
  (await readdir(tmpdir())).filter((name) => name.startsWith("mercurjs-"))

describe("transformImports", () => {
  it("rewrites the block aliases to the project's and leaves other imports alone", async () => {
    const raw = [
      'import { a } from "@/workflows/seller/steps"',
      'import { b } from "@/vendor/routes/x"',
      'import { c } from "@/admin"',
      'import { z } from "zod"',
      'import { d } from "./local"',
      "export const all = [a, b, c, z, d]",
    ].join("\n")

    const out = await transformImports({ filename: "block/file.ts", raw, config })

    expect(out).toContain('from "@acme/api/workflows/seller/steps"')
    expect(out).toContain('from "@acme/vendor/routes/x"')
    expect(out).toContain('from "@acme/admin"')
    expect(out).toContain('from "zod"')
    expect(out).toContain('from "./local"')
  })

  it("gives the same file the same answer twice", async () => {
    const raw = 'import { a } from "@/lib/x"\nexport const v = a\n'

    const first = await transformImports({ filename: "x.ts", raw, config })
    const second = await transformImports({ filename: "x.ts", raw, config })

    expect(second).toBe(first)
  })

  it("returns non-TypeScript files untouched", async () => {
    await expect(
      transformImports({ filename: "README.md", raw: "@/lib/x", config })
    ).resolves.toBe("@/lib/x")
  })

  it("leaves no directory behind in the temp folder", async () => {
    const before = await transformDirs()

    await transformImports({
      filename: "file.ts",
      raw: 'import { a } from "@/lib/x"\nexport const v = a\n',
      config,
    })

    expect(await transformDirs()).toEqual(before)
  })
})
