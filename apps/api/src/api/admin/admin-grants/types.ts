import { MemberAreaPermissions } from "@mercurjs/types"

/** One of `user_id` (an admin user) or `invite_id` (a pending invite) is set. */
export type AdminGrantResponse = {
  user_id: string | null
  invite_id: string | null
  role_id: string
  /** The user's own boxes; null when they are the role template's. */
  permissions: MemberAreaPermissions | null
}
