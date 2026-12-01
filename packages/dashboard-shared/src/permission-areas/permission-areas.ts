import {
  PERMISSION_RIGHT_RANK,
  PERMISSION_RIGHTS,
  type MemberAreaPermissions,
  type PermissionRight,
} from "@mercurjs/types/permissions"
import { z } from "zod"

const PermissionRightSchema = z.enum(PERMISSION_RIGHTS)

/** A checked area and its right, for every checked row of the table. */
export const AreaPermissionsSchema = z.record(z.string(), PermissionRightSchema)

const PermissionAreaSchema = z.object({
  id: z.string(),
  /** The lowest right that means anything: the boxes below it are not offered. */
  min_right: PermissionRightSchema.optional(),
  max_right: PermissionRightSchema,
  requires: z.array(
    z.object({
      from: PermissionRightSchema,
      area: z.string(),
      right: PermissionRightSchema,
    })
  ),
})

/** What a permission table route answers. */
export const PermissionAreasSchema = z.object({
  areas: z.array(PermissionAreaSchema),
  templates: z.record(z.string(), AreaPermissionsSchema),
})

export type PermissionArea = z.infer<typeof PermissionAreaSchema>
export type PermissionAreas = z.infer<typeof PermissionAreasSchema>

export const PERMISSION_AREA_COLUMNS: readonly PermissionRight[] = PERMISSION_RIGHTS

const LEFT_TO_RIGHT_ISOLATE = "⁦"
const POP_DIRECTIONAL_ISOLATE = "⁩"

/** Keeps an e-mail address left-to-right inside a right-to-left sentence. */
export const isolateLtr = (value: string): string =>
  `${LEFT_TO_RIGHT_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`

const atLeast = (
  granted: PermissionRight | undefined,
  required: PermissionRight
): boolean =>
  !!granted && PERMISSION_RIGHT_RANK[granted] >= PERMISSION_RIGHT_RANK[required]

const rightBelow = (right: PermissionRight): PermissionRight | undefined =>
  PERMISSION_RIGHTS[PERMISSION_RIGHTS.indexOf(right) - 1]

export const allRights = (areas: PermissionArea[]): MemberAreaPermissions =>
  Object.fromEntries(areas.map((area) => [area.id, area.max_right]))

export const isRightAvailable = (
  area: PermissionArea,
  column: PermissionRight
): boolean =>
  atLeast(area.max_right, column) &&
  (!area.min_right || atLeast(column, area.min_right))

/** Raises every area its checked areas depend on, until nothing changes. */
const withRequirements = (
  value: MemberAreaPermissions,
  areas: PermissionArea[]
): MemberAreaPermissions => {
  const next = { ...value }
  let changed = true
  while (changed) {
    changed = false
    for (const area of areas) {
      const right = next[area.id]
      for (const requirement of area.requires) {
        if (
          atLeast(right, requirement.from) &&
          !atLeast(next[requirement.area], requirement.right)
        ) {
          next[requirement.area] = requirement.right
          changed = true
        }
      }
    }
  }
  return next
}

/**
 * Checking a box also checks the lower ones of its row; unchecking one also
 * unchecks the higher ones. Dependencies are checked afterwards.
 */
export const toggleAreaRight = (
  value: MemberAreaPermissions,
  areas: PermissionArea[],
  areaId: string,
  column: PermissionRight,
  checked: boolean
): MemberAreaPermissions => {
  const next = { ...value }
  if (checked) {
    if (!atLeast(next[areaId], column)) {
      next[areaId] = column
    }
  } else {
    const area = areas.find(({ id }) => id === areaId)
    const lower = rightBelow(column)
    if (lower && area && isRightAvailable(area, lower)) {
      next[areaId] = lower
    } else {
      delete next[areaId]
    }
  }
  return withRequirements(next, areas)
}

export type RequiredRight = { right: PermissionRight; requiredBy: string[] }

/** For each area, the lowest right other checked areas force on it. */
export const requiredRights = (
  value: MemberAreaPermissions,
  areas: PermissionArea[]
): Map<string, RequiredRight> => {
  const required = new Map<string, RequiredRight>()
  for (const area of areas) {
    for (const requirement of area.requires) {
      if (!atLeast(value[area.id], requirement.from)) {
        continue
      }
      const current = required.get(requirement.area)
      required.set(requirement.area, {
        right:
          current && atLeast(current.right, requirement.right)
            ? current.right
            : requirement.right,
        requiredBy: [...(current?.requiredBy ?? []), area.id],
      })
    }
  }
  return required
}

export const isRightChecked = (
  value: MemberAreaPermissions,
  areaId: string,
  column: PermissionRight
): boolean => atLeast(value[areaId], column)

export const isRightLocked = (
  required: Map<string, RequiredRight>,
  areaId: string,
  column: PermissionRight
): boolean => {
  const entry = required.get(areaId)
  return !!entry && atLeast(entry.right, column)
}

const sameRights = (
  a: MemberAreaPermissions,
  b: MemberAreaPermissions
): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (a[key] !== b[key]) {
      return false
    }
  }
  return true
}

/** The questions a panel asks about its own roles and their boxes. */
export type RoleGrants = {
  isAdministrationRole: (roleId: string) => boolean
  /** The boxes a role starts with; administration holds every right. */
  templateFor: (roleId: string, data: PermissionAreas) => MemberAreaPermissions
  isCustomGrant: (
    roleId: string,
    value: MemberAreaPermissions,
    data: PermissionAreas
  ) => boolean
  /**
   * What the invite and grant routes take: nothing for administration (it
   * takes no boxes), null when the boxes match the template, else the boxes.
   */
  permissionsPayload: (
    roleId: string,
    value: MemberAreaPermissions,
    data: PermissionAreas
  ) => MemberAreaPermissions | null | undefined
  /** A stored grant, or the role template when there is none. */
  effectiveGrant: (
    roleId: string,
    custom: MemberAreaPermissions | null | undefined,
    data: PermissionAreas
  ) => MemberAreaPermissions
  /** Every role but administration must hold at least one checked area. */
  grantsSomething: (values: {
    role_id: string
    permissions: MemberAreaPermissions
  }) => boolean
}

export const createRoleGrants = (administrationRoleId: string): RoleGrants => {
  const isAdministrationRole = (roleId: string): boolean =>
    roleId === administrationRoleId

  const templateFor: RoleGrants["templateFor"] = (roleId, data) =>
    isAdministrationRole(roleId)
      ? allRights(data.areas)
      : { ...(data.templates[roleId] ?? {}) }

  const isCustomGrant: RoleGrants["isCustomGrant"] = (roleId, value, data) =>
    !isAdministrationRole(roleId) && !sameRights(value, templateFor(roleId, data))

  const permissionsPayload: RoleGrants["permissionsPayload"] = (
    roleId,
    value,
    data
  ) => {
    if (isAdministrationRole(roleId)) {
      return undefined
    }
    return isCustomGrant(roleId, value, data) ? value : null
  }

  return {
    isAdministrationRole,
    templateFor,
    isCustomGrant,
    permissionsPayload,
    effectiveGrant: (roleId, custom, data) =>
      !isAdministrationRole(roleId) && custom
        ? { ...custom }
        : templateFor(roleId, data),
    grantsSomething: ({ role_id, permissions }) =>
      isAdministrationRole(role_id) || Object.keys(permissions).length > 0,
  }
}
