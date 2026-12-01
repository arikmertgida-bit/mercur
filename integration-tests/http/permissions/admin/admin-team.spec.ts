import { IUserModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PERMISSIONS_MODULE } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { adminHeaders, createAdminUser } from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }
type Method = "get" | "post" | "delete"
type Check = [method: Method, url: string, allowed: boolean, body?: object]
type ErrorResponse = { status: number; data: { code?: string; message?: string } }

const SUPPORT = "role_admin_support"
const CATALOG = "role_admin_catalog"
const ACCOUNTING = "role_admin_accounting"
const ADMINISTRATION = "role_admin_administration"

const EMAIL = "team@kayi.test"

const inSequence = <T>(items: T[], run: (item: T) => Promise<void>): Promise<void> =>
  items.reduce<Promise<void>>((previous, item) => previous.then(() => run(item)), Promise.resolve())

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin team permissions", () => {
      let container: MedusaContainer
      let founderId: string
      let seller: Awaited<ReturnType<typeof createSellerUser>>
      let userId: string
      let headers: Headers

      const failure = (promise: Promise<unknown>): Promise<ErrorResponse> =>
        promise.then(
          () => {
            throw new Error("expected the request to fail")
          },
          (error: { response: ErrorResponse }) => error.response
        )

      const signFor = (actorId: string, authIdentityId: string): Headers => {
        const { jwtSecret, jwtOptions } = container.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        const token = jwt.sign(
          { actor_id: actorId, actor_type: "user", auth_identity_id: authIdentityId },
          jwtSecret,
          { expiresIn: "1d", ...jwtOptions }
        )
        return { headers: { authorization: `Bearer ${token}` } }
      }

      const invite = async (grant: object, email = EMAIL): Promise<string> => {
        const response = await api.post("/admin/admin-invites", { email, ...grant }, adminHeaders)
        expect(response.status).toBe(200)
        return response.data.invite.id
      }

      const accept = async (inviteId: string, email?: string) => {
        const userModule = container.resolve<IUserModuleService>(Modules.USER)
        const { token } = await userModule.retrieveInvite(inviteId, {
          select: ["id", "token"],
        })
        const signUp = await api.post("/auth/user/emailpass/register", {
          email: email ?? EMAIL,
          password: "somepassword",
        })
        return api.post(
          `/admin/invites/accept?token=${token}`,
          { first_name: "Team", last_name: "Member", ...(email ? { email } : {}) },
          { headers: { authorization: `Bearer ${signUp.data.token}` } }
        )
      }

      const join = async (grant: object): Promise<void> => {
        const inviteId = await invite(grant)
        const accepted = await accept(inviteId)
        expect(accepted.data.user.email).toBe(EMAIL)
        userId = accepted.data.user.id
        headers = signFor(userId, "unused")
      }

      const expectChecks = async (checks: Check[]): Promise<void> => {
        const wrong: string[] = []
        await inSequence(checks, async ([method, url, allowed, body]) => {
          const response =
            method === "post"
              ? await api.post(url, body ?? {}, headers).catch((error) => error.response)
              : await api[method](url, headers).catch((error) => error.response)
          if (allowed ? response.status === 403 : response.status !== 403) {
            wrong.push(`${method.toUpperCase()} ${url} -> ${response.status} (allowed=${allowed})`)
          }
        })
        expect(wrong).toEqual([])
      }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        const { user } = await createAdminUser(dbConnection, adminHeaders, container)
        founderId = user.id
        seller = await createSellerUser(container, {
          email: "team-seller@test.com",
          name: "Team Store",
          autoApprove: true,
        })
      })

      it("serves the approved table to the founder", async () => {
        const { data } = await api.get("/admin/admin-permission-areas", adminHeaders)
        expect(data.areas).toHaveLength(23)
        expect(data.roles).toEqual([ADMINISTRATION, SUPPORT, CATALOG, ACCOUNTING])
        expect(data.areas.find((area: { id: string }) => area.id === "messages")).toEqual({
          id: "messages",
          min_right: "edit",
          max_right: "edit",
          requires: [],
        })
        expect(data.templates[SUPPORT].orders).toBe("view")
      })

      it("applies the support template for real", async () => {
        await join({ role_id: SUPPORT })

        const me = await api.get("/admin/users/me?fields=+permissions", headers)
        expect(me.data.user.permissions.orders).toBe("view")
        expect(me.data.user.permissions.users).toBeUndefined()

        const id = seller.seller.id
        await expectChecks([
          ["get", "/admin/orders", true],
          ["get", "/admin/order-groups", true],
          ["get", "/admin/customers", true],
          ["get", "/admin/products", true],
          ["get", "/admin/sellers", true],
          ["get", `/admin/sellers/${id}/members`, true],
          ["get", "/admin/reviews", true],
          ["post", "/admin/review-reports/missing/resolve", true],
          ["get", "/admin/product-reports", true],
          ["get", "/admin/requests/product_category", true],
          ["get", "/admin/stores", true],
          ["get", "/admin/regions", true],
          ["get", "/admin/feature-flags", true],

          ["delete", "/admin/product-reports/missing", false],
          ["post", "/admin/requests/product_category/missing/accept", false],
          ["post", `/admin/sellers/${id}`, false, { name: "Renamed" }],
          ["post", `/admin/sellers/${id}/suspend`, false],
          ["post", `/admin/sellers/${id}/payment-details`, false],
          ["post", `/admin/sellers/${id}/members/invite`, false],
          ["post", "/admin/orders/missing/cancel", false],
          ["post", "/admin/payments/missing/refund", false],
          ["delete", "/admin/customers/missing", false],
          ["post", "/admin/products/batch", false, { delete: ["prod_missing"] }],
          ["get", "/admin/commission-rates", false],
          ["get", "/admin/payouts", false],
          ["get", "/admin/price-lists", false],
          ["get", "/admin/wishlist", false],
          ["get", "/admin/dashboard", false],
          ["post", "/admin/regions", false],
          ["post", "/admin/stores/missing", false],
          ["get", "/admin/notifications", false],
          ["get", "/admin/workflows-executions", false],
          ["post", "/admin/uploads", false],
        ])
      })

      it("keeps admin users and API keys the founder's alone", async () => {
        const founderOnly: Check[] = [
          ["get", "/admin/users", false],
          ["get", `/admin/users/${founderId}`, false],
          ["post", `/admin/users/${founderId}`, false, { first_name: "X" }],
          ["delete", `/admin/users/${founderId}`, false],
          ["post", "/admin/invites", false, { email: "x@kayi.test" }],
          ["get", "/admin/invites", false],
          ["post", "/admin/admin-invites", false, { email: "x@kayi.test", role_id: ADMINISTRATION }],
          ["get", "/admin/admin-grants", false],
          ["get", "/admin/admin-permission-areas", false],
          ["get", "/admin/api-keys", false],
          ["post", "/admin/api-keys", false, { title: "k", type: "secret" }],
        ]
        await join({ role_id: ADMINISTRATION })
        await expectChecks([
          ...founderOnly,
          ["post", `/admin/admin-grants/${userId}`, false, { role_id: ADMINISTRATION }],
          ["get", "/admin/payouts", true],
          ["get", "/admin/dashboard", true],
          ["post", `/admin/sellers/${seller.seller.id}`, true, { is_premium: true }],
          ["get", "/admin/workflows-executions", true],
        ])
      })

      it("uses the founder's own boxes and replaces them when they change", async () => {
        await join({ role_id: SUPPORT, permissions: { customers: "manage", wishlists: "view" } })
        await expectChecks([
          ["get", "/admin/customers", true],
          ["delete", "/admin/customers/missing", true],
          ["get", "/admin/wishlist", true],
          ["delete", "/admin/wishlist/missing", false],
          ["get", "/admin/orders", false],
        ])

        const changed = await api.post(
          `/admin/admin-grants/${userId}`,
          { role_id: ACCOUNTING, permissions: { orders: "view" } },
          adminHeaders
        )
        expect(changed.data.grant).toEqual({
          user_id: userId,
          invite_id: null,
          role_id: ACCOUNTING,
          permissions: { orders: "view" },
        })
        await expectChecks([
          ["get", "/admin/orders", true],
          ["get", "/admin/customers", false],
          ["get", "/admin/wishlist", false],
        ])

        await api.post(`/admin/admin-grants/${userId}`, { role_id: CATALOG }, adminHeaders)
        await expectChecks([
          ["get", "/admin/products", true],
          ["get", "/admin/orders", false],
        ])
        const grants = await api.get("/admin/admin-grants", adminHeaders)
        expect(grants.data).toEqual({
          founder_user_id: founderId,
          grants: [{ user_id: userId, invite_id: null, role_id: CATALOG, permissions: null }],
        })
      })

      it("separates store approval and premium from editing a store", async () => {
        await join({ role_id: SUPPORT, permissions: { stores: "edit" } })
        const url = `/admin/sellers/${seller.seller.id}`
        await expectChecks([
          ["post", url, true, { description: "Edited" }],
          ["post", url, false, { status: "suspended" }],
          ["post", url, false, { is_premium: true }],
          ["post", `${url}/SUSPEND/`, false],
          ["post", "/admin/sellers", false, { status: "open" }],
        ])
      })

      it("cuts a store's bank details out of every answer without the right", async () => {
        await api.post(
          `/admin/sellers/${seller.seller.id}/payment-details`,
          { country_code: "tr", holder_name: "Team Store", iban: "TR000000000000000000000001" },
          adminHeaders
        )
        const url = `/admin/sellers/${seller.seller.id}`
        const full = await api.get(url, adminHeaders)
        expect(full.data.seller.payment_details.iban).toBe("TR000000000000000000000001")

        await join({ role_id: SUPPORT })
        await inSequence([url, "/admin/sellers", `${url}?fields=id,*payment_details`], async (path) => {
          const limited = await api.get(path, headers)
          expect(`${path} ${JSON.stringify(limited.data).includes("TR00000")}`).toBe(`${path} false`)
        })

        await api.post(`/admin/admin-grants/${userId}`, { role_id: ACCOUNTING }, adminHeaders)
        const accounting = await api.get(url, headers)
        expect(accounting.data.seller.payment_details.iban).toBe("TR000000000000000000000001")
      })

      it("rejects boxes the table does not offer and protects the founder", async () => {
        const invalid: object[] = [
          { role_id: ADMINISTRATION, permissions: { orders: "view" } },
          { role_id: SUPPORT, permissions: {} },
          { role_id: SUPPORT, permissions: { users: "manage" } },
          { role_id: SUPPORT, permissions: { returns: "view" } },
          { role_id: SUPPORT, permissions: { dashboard: "edit" } },
        ]
        await inSequence(invalid, async (grant) => {
          const error = await failure(
            api.post("/admin/admin-invites", { email: EMAIL, ...grant }, adminHeaders)
          )
          expect([error.status, error.data.code]).toEqual([400, "admin_permissions_invalid"])
        })
        const unknownRole = await failure(
          api.post("/admin/admin-invites", { email: EMAIL, role_id: "role_made_up" }, adminHeaders)
        )
        expect(unknownRole.status).toBe(400)
        const invites = await api.get("/admin/invites", adminHeaders)
        expect(invites.data.invites).toEqual([])

        const refused = await Promise.all([
          failure(api.post(`/admin/admin-grants/${founderId}`, { role_id: SUPPORT }, adminHeaders)),
          failure(api.delete(`/admin/users/${founderId}`, adminHeaders)),
        ])
        expect(refused.map(({ status, data }) => [status, data.code])).toEqual([
          [400, "admin_founder_protected"],
          [400, "admin_founder_protected"],
        ])
        const missing = await failure(
          api.post("/admin/admin-grants/user_missing", { role_id: SUPPORT }, adminHeaders)
        )
        expect(missing.status).toBe(404)
        expect((await api.get("/admin/users", adminHeaders)).data.users).toHaveLength(1)
      })

      it("gives nothing without a grant, closes unknown routes and drops deleted users", async () => {
        const userModule = container.resolve<IUserModuleService>(Modules.USER)
        const plain = await userModule.createInvites({ email: EMAIL })
        const accepted = await accept(plain.id)
        userId = accepted.data.user.id
        headers = signFor(userId, "unused")
        await expectChecks([
          ["get", "/admin/orders", false],
          ["get", "/admin/regions", false],
          ["get", "/admin/rbac/roles", false],
          ["get", "/admin/search", false],
          ["get", "/admin/route-that-does-not-exist", false],
          ["get", "/admin/users/me", true],
        ])

        await api.post(`/admin/admin-grants/${userId}`, { role_id: ADMINISTRATION }, adminHeaders)
        await expectChecks([["get", "/admin/orders", true]])
        await api.delete(`/admin/users/${userId}`, adminHeaders)
        await expectChecks([["get", "/admin/orders", false]])
      })

      it("invites only with rights; the rightless Medusa invite is closed", async () => {
        const closed = await failure(
          api.post("/admin/invites", { email: EMAIL }, adminHeaders)
        )
        expect(closed.status).toBe(404)
        expect((await api.get("/admin/invites", adminHeaders)).data.invites).toEqual([])

        const inviteId = await invite({ role_id: SUPPORT })
        const resent = await api.post(`/admin/invites/${inviteId}/resend`, {}, adminHeaders)
        expect(resent.data.invite.id).toBe(inviteId)
        const grants = await api.get("/admin/admin-grants", adminHeaders)
        expect(grants.data.grants).toEqual([
          { user_id: null, invite_id: inviteId, role_id: SUPPORT, permissions: null },
        ])
      })

      it("shows a store member's own boxes to whoever may see the members", async () => {
        const sellerId = seller.seller.id
        const table = await api.get("/admin/member-permission-areas", adminHeaders)
        expect(table.data.areas).toHaveLength(17)

        const members = await api.get(`/admin/sellers/${sellerId}/members`, adminHeaders)
        expect(members.data.seller_members).toEqual([
          expect.objectContaining({ is_owner: true, custom_permissions: null }),
        ])

        await join({ role_id: SUPPORT })
        await expectChecks([["get", "/admin/member-permission-areas", true]])
        await api.post(`/admin/admin-grants/${userId}`, { role_id: ACCOUNTING }, adminHeaders)
        await expectChecks([["get", "/admin/member-permission-areas", false]])
      })

      it("accepts an invite only for the invited e-mail", async () => {
        const inviteId = await invite({ role_id: SUPPORT })
        const error = await failure(accept(inviteId, "someone-else@kayi.test"))
        expect([error.status, error.data.code]).toEqual([400, "admin_invite_email_mismatch"])

        const bad = await failure(
          api.post(
            "/admin/invites/accept?token=not-a-token",
            { first_name: "X" },
            {
              headers: {
                authorization: `Bearer ${
                  (
                    await api.post("/auth/user/emailpass/register", {
                      email: "third@kayi.test",
                      password: "somepassword",
                    })
                  ).data.token
                }`,
              },
            }
          )
        )
        expect(bad.status).toBe(401)
        expect((await api.get("/admin/users", adminHeaders)).data.users).toHaveLength(1)
      })

      it("forgets the grant of a withdrawn invite", async () => {
        const inviteId = await invite({ role_id: SUPPORT })
        await api.delete(`/admin/invites/${inviteId}`, adminHeaders)

        const service = container.resolve<{
          listAdminUserGrants: (filters: object) => Promise<object[]>
        }>(PERMISSIONS_MODULE)
        // The subscriber runs after the answer.
        const grantsLeft = async (attempts: number): Promise<object[]> => {
          const left = await service.listAdminUserGrants({})
          if (!left.length || !attempts) {
            return left
          }
          await new Promise((resolve) => setTimeout(resolve, 100))
          return grantsLeft(attempts - 1)
        }
        expect(await grantsLeft(20)).toEqual([])
      })

      it("signs every team member into the shared support inbox", async () => {
        const tokenOf = async (as: Headers) => {
          const { data } = await api.get("/admin/custom/messenger-token", as)
          const payload = jwt.decode(data.token)
          if (!payload || typeof payload === "string") {
            throw new Error("expected a token payload")
          }
          return { actor: payload.actor_id, can_moderate: payload.can_moderate }
        }
        expect(await tokenOf(adminHeaders as Headers)).toEqual({
          actor: founderId,
          can_moderate: true,
        })

        await join({ role_id: SUPPORT })
        expect(await tokenOf(headers)).toEqual({ actor: founderId, can_moderate: false })

        await api.post(`/admin/admin-grants/${userId}`, { role_id: ACCOUNTING }, adminHeaders)
        await expectChecks([["get", "/admin/custom/messenger-token", false]])
      })
    })
  },
})
