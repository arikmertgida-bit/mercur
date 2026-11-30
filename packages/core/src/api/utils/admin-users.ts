import { IUserModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/**
 * The founder is the platform's first user: the account the marketplace was
 * set up with. It always holds every right and can be neither deleted nor
 * limited, so the panel can never lock itself out.
 */
export async function resolveFounderUserId(
  container: MedusaContainer
): Promise<string | null> {
  const userModule = container.resolve<IUserModuleService>(Modules.USER)
  const [founder] = await userModule.listUsers(
    {},
    { select: ["id"], order: { created_at: "ASC", id: "ASC" }, take: 1 }
  )

  return founder?.id ?? null
}

export async function resolveAdminUserContext(
  container: MedusaContainer,
  userId: string
): Promise<{ user_exists: boolean; user_is_founder: boolean }> {
  const founderId = await resolveFounderUserId(container)
  if (founderId === userId) {
    return { user_exists: true, user_is_founder: true }
  }

  const userModule = container.resolve<IUserModuleService>(Modules.USER)
  const [user] = await userModule.listUsers(
    { id: [userId] },
    { select: ["id"], take: 1 }
  )

  return { user_exists: !!user, user_is_founder: false }
}
