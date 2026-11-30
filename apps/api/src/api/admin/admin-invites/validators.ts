import { z } from "zod"

import { AdminSetGrant } from "../admin-grants/validators"

export type AdminInviteUserType = z.infer<typeof AdminInviteUser>
export const AdminInviteUser = AdminSetGrant.extend({
  email: z.string().trim().toLowerCase().email(),
})
