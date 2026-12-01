import {
  AreaPermissionsSchema,
  PermissionAreasSchema,
  type PermissionAreas,
} from "@mercurjs/dashboard-shared"
import type { MemberAreaPermissions } from "@mercurjs/types/permissions"
import {
  UseMutationOptions,
  UseMutationResult,
  UseQueryOptions,
  UseQueryResult,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import { z } from "zod"

import { fetchQuery } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { invitesQueryKeys } from "./invites"

// Kayı's own routes: they are not in core's typed client, so their answers are
// validated here.
const ADMIN_TEAM_QUERY_KEY = "admin_team" as const
const adminTeamQueryKeys = {
  areas: [ADMIN_TEAM_QUERY_KEY, "areas"],
  grants: [ADMIN_TEAM_QUERY_KEY, "grants"],
  memberAreas: [ADMIN_TEAM_QUERY_KEY, "member_areas"],
}

const AdminGrantSchema = z.object({
  user_id: z.string().nullable(),
  invite_id: z.string().nullable(),
  role_id: z.string(),
  permissions: AreaPermissionsSchema.nullable(),
})

const AdminGrantsSchema = z.object({
  founder_user_id: z.string().nullable(),
  grants: z.array(AdminGrantSchema),
})

const SetAdminGrantResponseSchema = z.object({ grant: AdminGrantSchema })

const InviteAdminUserResponseSchema = z.object({
  invite: z.object({ id: z.string(), email: z.string() }),
  grant: AdminGrantSchema,
})

export type AdminGrant = z.infer<typeof AdminGrantSchema>
export type AdminGrants = z.infer<typeof AdminGrantsSchema>

export type SetAdminGrantPayload = {
  role_id: string
  permissions?: MemberAreaPermissions | null
}

export type InviteAdminUserPayload = SetAdminGrantPayload & { email: string }

type QueryOptions<TData> = Omit<UseQueryOptions<TData>, "queryKey" | "queryFn">

const fetchAreas = async (url: string): Promise<PermissionAreas> =>
  PermissionAreasSchema.parse(await fetchQuery(url, { method: "GET" }))

/** The admin invite checkbox table and the role templates that prefill it. */
export const useAdminPermissionAreas = (
  options?: QueryOptions<PermissionAreas>
): UseQueryResult<PermissionAreas> =>
  useQuery({
    queryKey: adminTeamQueryKeys.areas,
    queryFn: () => fetchAreas("/admin/admin-permission-areas"),
    staleTime: Infinity,
    ...options,
  })

/** The table a store's members are granted from. */
export const useMemberPermissionAreas = (
  options?: QueryOptions<PermissionAreas>
): UseQueryResult<PermissionAreas> =>
  useQuery({
    queryKey: adminTeamQueryKeys.memberAreas,
    queryFn: () => fetchAreas("/admin/member-permission-areas"),
    staleTime: Infinity,
    ...options,
  })

/** What every admin user and pending invite may do, and who the founder is. */
export const useAdminGrants = (
  options?: QueryOptions<AdminGrants>
): UseQueryResult<AdminGrants> =>
  useQuery({
    queryKey: adminTeamQueryKeys.grants,
    queryFn: async () =>
      AdminGrantsSchema.parse(
        await fetchQuery("/admin/admin-grants", { method: "GET" })
      ),
    ...options,
  })

export const useSetAdminGrant = (
  userId: string,
  options?: UseMutationOptions<
    z.infer<typeof SetAdminGrantResponseSchema>,
    Error,
    SetAdminGrantPayload
  >
): UseMutationResult<
  z.infer<typeof SetAdminGrantResponseSchema>,
  Error,
  SetAdminGrantPayload
> =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      SetAdminGrantResponseSchema.parse(
        await fetchQuery(`/admin/admin-grants/${userId}`, {
          method: "POST",
          body: payload,
        })
      ),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: adminTeamQueryKeys.grants })
      options?.onSuccess?.(data, variables, context)
    },
  })

export const useInviteAdminUser = (
  options?: UseMutationOptions<
    z.infer<typeof InviteAdminUserResponseSchema>,
    Error,
    InviteAdminUserPayload
  >
): UseMutationResult<
  z.infer<typeof InviteAdminUserResponseSchema>,
  Error,
  InviteAdminUserPayload
> =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      InviteAdminUserResponseSchema.parse(
        await fetchQuery("/admin/admin-invites", {
          method: "POST",
          body: payload,
        })
      ),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: invitesQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: adminTeamQueryKeys.grants })
      options?.onSuccess?.(data, variables, context)
    },
  })
