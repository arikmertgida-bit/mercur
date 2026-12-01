import fs from "fs"
import path from "path"
import { describe, expect, test } from "vitest"

/**
 * A team member only sees the actions their permissions allow (9e-4b): an
 * action menu or a "create" link without a permission is shown to everyone
 * and lands a limited user on "Access denied" or a 403. Every page that
 * renders one must gate it (`permission` on the action, `PermissionAction`,
 * or `useCan`). The exceptions below are reached only through a route that
 * already requires the right.
 */

const SRC = path.resolve(__dirname, "../../..")
const ROOTS = [path.join(SRC, "pages"), path.resolve(SRC, "../../../apps/admin-test/src/routes")]

const UNGATED_BY_DESIGN: Record<string, string> = {
  "pages/orders/order-create-edit/components/order-edit-create-form/order-edit-item.tsx": "inside the order edit form (orders.edits:edit route)",
  "pages/orders/order-create-exchange/components/exchange-create-form/exchange-outbound-item.tsx": "inside the exchange form (orders.returns:edit route)",
  "pages/orders/order-create-claim/components/claim-create-form/claim-outbound-item.tsx": "inside the claim form (orders.returns:edit route)",
  "pages/orders/order-create-exchange/components/exchange-create-form/exchange-inbound-item.tsx": "inside the exchange form (orders.returns:edit route)",
  "pages/orders/order-create-claim/components/claim-create-form/claim-inbound-item.tsx": "inside the claim form (orders.returns:edit route)",
  "pages/orders/order-create-return/components/return-create-form/return-item.tsx": "inside the return form (orders.returns:edit route)",
  "pages/products/product-create/components/product-create-details-form/components/product-create-details-media-section/product-create-details-media-section.tsx": "inside the product create form (products:edit route)",
  "pages/profile/profile-detail/components/profile-general-section/profile-general-section.tsx": "the user's own profile",
}

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : files(full)
    }
    return entry.name.endsWith(".tsx") ? [full] : []
  })

const relative = (file: string): string =>
  file.startsWith(SRC) ? path.relative(SRC, file).split(path.sep).join("/") : path.relative(path.resolve(SRC, "../../.."), file).split(path.sep).join("/")

const GATE = /permission[:=]|PermissionAction|PermissionGuard|useCan\(|usePermissionGate\(/
const withoutComments = (source: string): string =>
  source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const offenders = ROOTS.flatMap(files).filter((file) => {
  const source = withoutComments(fs.readFileSync(file, "utf-8"))
  const hasActions = /<ActionMenu\b/.test(source) || /<Link\s+to="(create|invite|bulk-edit)"/.test(source)
  return hasActions && !GATE.test(source) && !(relative(file) in UNGATED_BY_DESIGN)
})

describe("admin actions declare their permission", () => {
  test("scans the admin pages", () => {
    expect(ROOTS.flatMap(files).length).toBeGreaterThan(300)
  })

  test("no action menu or create link is shown without a permission check", () => {
    expect(offenders.map(relative)).toEqual([])
  })

  test("every exception still exists", () => {
    for (const file of Object.keys(UNGATED_BY_DESIGN)) {
      expect(fs.existsSync(path.join(SRC, file)), file).toBe(true)
    }
  })
})
