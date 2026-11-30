import {
  MemberAreaPermissions,
  PermissionDefinition,
  PermissionMap,
  PermissionRight,
} from "@mercurjs/types"
import { satisfiesRight } from "@mercurjs/core/permissions/registry"

/** `from`: the key joins once the area holds that right; `max` caps it. */
export type AreaKey = { key: string; from?: PermissionRight; max?: PermissionRight }

/**
 * Once an area holds at least `from`, `area` must hold at least `right`. The
 * panel checks and locks these itself; the server rejects grants without them.
 */
export interface AreaRequirement<TId extends string> {
  from: PermissionRight
  area: TId
  right: PermissionRight
}

/** One row of a checkbox table; an area right is granted to each of its keys. */
export interface PermissionArea<TId extends string> {
  id: TId
  /** The lowest right that means anything; lower ones are rejected. */
  min_right?: PermissionRight
  max_right: PermissionRight
  keys: AreaKey[]
  requires?: AreaRequirement<TId>[]
}

function findArea<TId extends string>(
  areas: PermissionArea<TId>[],
  id: string
): PermissionArea<TId> | undefined {
  return areas.find((area) => area.id === id)
}

function lowerRight(a: PermissionRight, b: PermissionRight): PermissionRight {
  return satisfiesRight(a, b) ? b : a
}

/** Base rights plus every granted area's keys; unknown areas are ignored here. */
export function expandAreas<TId extends string>(
  areas: PermissionArea<TId>[],
  base: PermissionMap,
  grant: MemberAreaPermissions
): PermissionMap {
  const expanded: PermissionMap = { ...base }

  for (const [areaId, areaRight] of Object.entries(grant)) {
    const area = findArea(areas, areaId)
    if (!area) {
      continue
    }
    const right = lowerRight(areaRight, area.max_right)
    for (const { key, from, max } of area.keys) {
      if (from && !satisfiesRight(right, from)) {
        continue
      }
      const keyRight = max ? lowerRight(right, max) : right
      if (!satisfiesRight(expanded[key], keyRight)) {
        expanded[key] = keyRight
      }
    }
  }

  return expanded
}

/**
 * False for unknown areas, rights outside an area's range and grants whose
 * area or catalog dependencies are left unchecked.
 */
export function isValidAreaGrant<TId extends string>(
  areas: PermissionArea<TId>[],
  base: PermissionMap,
  grant: MemberAreaPermissions,
  surfaceCatalog: PermissionDefinition[]
): boolean {
  for (const [areaId, right] of Object.entries(grant)) {
    const area = findArea(areas, areaId)
    if (
      !area ||
      !satisfiesRight(area.max_right, right) ||
      (area.min_right && !satisfiesRight(right, area.min_right))
    ) {
      return false
    }
    for (const requirement of area.requires ?? []) {
      if (
        satisfiesRight(right, requirement.from) &&
        !satisfiesRight(grant[requirement.area], requirement.right)
      ) {
        return false
      }
    }
  }

  const expanded = expandAreas(areas, base, grant)
  const byKey = new Map(
    surfaceCatalog.map((definition) => [definition.key, definition])
  )

  return Object.keys(expanded).every((key) => {
    const definition = byKey.get(key)
    return (
      !!definition &&
      (definition.requires ?? []).every((requirement) =>
        satisfiesRight(expanded[requirement.key], requirement.right)
      )
    )
  })
}

/** What an expanded grant holds in the catalog; unknown keys and rights drop out. */
export function toCatalogPermissions(
  expanded: PermissionMap,
  surfaceCatalog: PermissionDefinition[]
): PermissionMap {
  const granted: PermissionMap = {}
  for (const definition of surfaceCatalog) {
    const right = expanded[definition.key]
    if (right && definition.rights.includes(right)) {
      granted[definition.key] = right
    }
  }
  return granted
}
