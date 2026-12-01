import { readFileSync } from "fs"
import { join } from "path"
import { z } from "zod"

// The panels import `Routes` from `@mercurjs/core/_generated`. The generated
// file refers to its routes relatively (`../src/api/...`), so it has to sit
// next to the emitted declarations: resolved from the package root it pulls
// core's TypeScript sources into the panels' own compilation, where they are
// checked with the wrong compiler options (no legacy decorators).
const CORE_ROOT = join(__dirname, "..", "..")

const PackageJsonSchema = z.object({
  files: z.array(z.string()),
  exports: z.object({ "./_generated": z.object({ types: z.string() }) }),
  scripts: z.object({
    build: z.string(),
    prepublishOnly: z.string(),
    "copy:route-types": z.string(),
  }),
})

const readPackageJson = (): z.infer<typeof PackageJsonSchema> => {
  try {
    return PackageJsonSchema.parse(
      JSON.parse(readFileSync(join(CORE_ROOT, "package.json"), "utf8"))
    )
  } catch (error) {
    throw new Error(`packages/core/package.json invalid: ${String(error)}`, {
      cause: error,
    })
  }
}

describe("packages/core route types entry", () => {
  it("serves the route types from the emitted declarations", () => {
    const { files, exports, scripts } = readPackageJson()

    expect(exports["./_generated"].types).toBe(
      "./.medusa/server/.mercur/routes.d.ts"
    )
    expect(files).toContain(".medusa/server")
    expect(scripts["copy:route-types"]).toContain(".medusa/server/.mercur")
    expect(scripts.build).toMatch(/tsc .*copy:route-types/)
    expect(scripts.prepublishOnly).toMatch(/tsc .*copy:route-types/)
  })
})
