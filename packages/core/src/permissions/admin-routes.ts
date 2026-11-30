import { PermissionRequirement, PermissionRight } from "@mercurjs/types"

/**
 * One row of the admin route map. `null` in `methods` opens the method to
 * every admin user; a right replaces the method's default one. With `anyOf`,
 * holding one of the requirements is enough, whatever the method.
 */
export type AdminRoutePermission = {
  pattern: RegExp
  key: string
  methods?: Partial<Record<string, PermissionRight | null>>
  anyOf?: PermissionRequirement[]
}

declare global {
  var __mercurAdminRoutePermissions:
    | Map<string, AdminRoutePermission>
    | undefined
}

// On globalThis for the same reason as the permission catalog: plugins may
// bundle their own copy of core.
const registry: Map<string, AdminRoutePermission> =
  (globalThis.__mercurAdminRoutePermissions ??= new Map())

/**
 * Registers the permissions of a project's own /admin routes. They are checked
 * before core's map; a route in neither map is closed to limited admin users.
 */
export function defineAdminRoutePermissions(
  rules: AdminRoutePermission[]
): AdminRoutePermission[] {
  for (const rule of rules) {
    registry.set(rule.pattern.source, rule)
  }

  return rules
}

export function getAdminRoutePermissions(): AdminRoutePermission[] {
  return [...registry.values()]
}
