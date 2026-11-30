import { resolveFounderUserId } from "@mercurjs/core/api/utils/admin-users"
import type { MedusaContainer } from "@medusajs/framework/types"

/**
 * The platform's side of every vendor ↔ admin support conversation in
 * kayi-messenger: the founder's identity. Team members with the messages right
 * share this one inbox, so a seller always has a single counterpart.
 */
export async function resolveAdminSupportUserId(
  scope: MedusaContainer
): Promise<string | null> {
  return await resolveFounderUserId(scope)
}
