import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  findUnhandledMutations,
  unhandledMutationCounts,
} from "./unhandled-mutation-rejection"
import { WHOLE_TREE_SCAN_TIMEOUT_MS } from "./whole-tree-scan"

const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url))
const DIRS = [
  fileURLToPath(new URL("../../", import.meta.url)),
  fileURLToPath(new URL("../../../../../apps/vendor/src/", import.meta.url)),
]

describe("unhandled mutation rejections", () => {
  it("flags an uncaught mutateAsync, also under another name", () => {
    const sample = [
      "const A = () => {",
      "  const { mutateAsync } = useA()",
      "  const { mutateAsync: remove } = useB()",
      "  const save = form.handleSubmit(async (v) => {",
      "    await mutateAsync(v, { onError: (e) => toast.error(e.message) })",
      "  })",
      "  const drop = async () => { await remove() }",
      "  const safe = async () => {",
      "    try { await mutateAsync(1) } catch (e) { toast.error(e.message) }",
      "    await remove().catch(() => undefined)",
      "    mutate(1, { onError: (e) => toast.error(e.message) })",
      "  }",
      "}",
    ].join("\n")

    expect(findUnhandledMutations("sample.tsx", sample)).toEqual([
      "sample.tsx:5",
      "sample.tsx:7",
    ])
  })

  it("no file leaves a mutateAsync rejection uncaught", () => {
    const counts = unhandledMutationCounts(ROOT, DIRS)

    expect([...counts]).toEqual([])
  }, WHOLE_TREE_SCAN_TIMEOUT_MS)
})
