import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework"
import { ConfigModule } from "@medusajs/framework/types"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import {
  IPermissionResolver,
  MISSING_PERMISSION_CODE,
  PERMISSIONS_MODULE,
  PermissionActor,
  PermissionMap,
  PermissionRequirement,
  PermissionRight,
  PermissionSurface,
} from "@mercurjs/types"

import {
  getPermissionCatalog,
  grantAll,
  satisfiesRight,
  validatePermissionCatalog,
} from "../../permissions"
import { resolveAdminUserContext } from "./admin-users"
import { redactRestrictedFields } from "./redact-restricted-fields"

declare module "express" {
  interface Request {
    permissions?: PermissionMap
    permissions_enforced?: boolean
    required_permissions?: PermissionRequirement[]
  }
}

export function isPermissionsModuleEnabled(config: ConfigModule): boolean {
  const entry = config.modules?.[PERMISSIONS_MODULE]

  if (!entry) {
    return false
  }

  return !(typeof entry === "object" && "disable" in entry && entry.disable)
}

export function getPermissionResolver(
  req: AuthenticatedMedusaRequest
): IPermissionResolver | undefined {
  const config = req.scope.resolve<ConfigModule>(
    ContainerRegistrationKeys.CONFIG_MODULE
  )

  if (!isPermissionsModuleEnabled(config)) {
    return undefined
  }

  return req.scope.resolve<IPermissionResolver>(PERMISSIONS_MODULE)
}

let catalogValidated = false

export function resolvePermissionsMiddleware(surface: PermissionSurface) {
  return async (
    req: AuthenticatedMedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    const catalog = getPermissionCatalog()
    if (!catalogValidated) {
      validatePermissionCatalog(catalog)
      catalogValidated = true
    }
    const resolver = getPermissionResolver(req)
    const actorId = req.auth_context?.actor_id

    if (!resolver || !actorId) {
      req.permissions = grantAll(catalog)
      req.permissions_enforced = false
      return next()
    }

    let adminUser: Pick<PermissionActor, "user_exists" | "user_is_founder"> = {}
    if (surface === "admin" && req.auth_context.actor_type === "user") {
      try {
        adminUser = await resolveAdminUserContext(req.scope, actorId)
      } catch (error) {
        return next(error)
      }
    }

    const actor: PermissionActor = {
      ...adminUser,
      actor_type: req.auth_context.actor_type,
      actor_id: actorId,
      surface,
      seller_id: req.seller_context?.seller_id,
      seller_member_id: req.seller_context?.seller_member?.id,
      seller_member_role_id: req.seller_context?.seller_member?.role_id ?? null,
      seller_member_is_owner: req.seller_context?.seller_member?.is_owner ?? false,
      seller_member_permissions:
        req.seller_context?.seller_member?.custom_permissions ?? null,
    }

    try {
      req.permissions = await resolver.resolvePermissions(actor, catalog)
      req.permissions_enforced = true
      if (surface === "admin") {
        redactRestrictedFields(res, req.permissions)
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

/** For handlers whose answer, not their access, depends on a right. */
export function hasPermission(
  req: AuthenticatedMedusaRequest,
  key: string,
  right: PermissionRight
): boolean {
  return satisfiesRight(req.permissions?.[key], right)
}

export const REQUIRED_PERMISSION = Symbol.for("mercur:required-permission")

/**
 * A denial is handed to the error handler instead of being written here, so
 * the app's error layer (apps/api vendor/admin-error-i18n) answers in the
 * caller's language. FORBIDDEN keeps the 403 status; `code` stays
 * MISSING_PERMISSION_CODE for clients that branch on it.
 */
function missingPermissionError(
  requirements: PermissionRequirement[]
): MedusaError {
  return new MedusaError(
    MedusaError.Types.FORBIDDEN,
    `Missing required permission: ${requirements
      .map((requirement) => `${requirement.key}:${requirement.right}`)
      .join(" or ")}`,
    MISSING_PERMISSION_CODE
  )
}

export function requirePermission(key: string, right: PermissionRight) {
  const middleware = (
    req: AuthenticatedMedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    req.required_permissions ??= []
    req.required_permissions.push({ key, right })

    // Routes reached before the resolving middleware (public or pre-seller
    // routes) have nothing to enforce against.
    if (!req.permissions_enforced) {
      return next()
    }

    if (satisfiesRight(req.permissions?.[key], right)) {
      return next()
    }

    return next(missingPermissionError([{ key, right }]))
  }

  return Object.assign(middleware, {
    [REQUIRED_PERMISSION]: { key, right },
  })
}

/**
 * Passes when the actor holds any one of the requirements. For routes shared
 * by several domains, e.g. uploads used by both products and the store profile.
 */
export function requireAnyPermission(requirements: PermissionRequirement[]) {
  const middleware = (
    req: AuthenticatedMedusaRequest,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ) => {
    req.required_permissions ??= []
    req.required_permissions.push(...requirements)

    if (!req.permissions_enforced) {
      return next()
    }

    if (
      requirements.some(({ key, right }) =>
        satisfiesRight(req.permissions?.[key], right)
      )
    ) {
      return next()
    }

    return next(missingPermissionError(requirements))
  }

  return Object.assign(middleware, {
    [REQUIRED_PERMISSION]: requirements[0],
  })
}

export const PERMISSIONS_FIELD = "permissions"

/**
 * `permissions` is a virtual field: pull it out of the query config before it
 * reaches `query.graph`, and report whether the client asked for it.
 */
export function takePermissionsField(req: AuthenticatedMedusaRequest): boolean {
  const fields = req.queryConfig?.fields ?? []
  const requested = fields.includes(PERMISSIONS_FIELD)

  if (requested) {
    req.queryConfig.fields = fields.filter((field) => field !== PERMISSIONS_FIELD)
  }

  return requested
}

export function attachPermissions<T>(
  req: AuthenticatedMedusaRequest,
  entity: T,
  requested: boolean
): T & { permissions?: PermissionMap } {
  // An unset `permissions` key is dropped when the response is serialized.
  const permissions =
    requested && req.permissions_enforced ? req.permissions : undefined
  return { ...entity, permissions }
}
