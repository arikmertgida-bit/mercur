import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import {
  releaseCustomerAuthIdentities,
  restoreCustomerAuthIdentities,
} from "../release-customer-auth-identity"

type Identity = { id: string; app_metadata: Record<string, string | null> | null }
type Update = { id: string; app_metadata: Record<string, string | null> | null }

const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const setup = (identities: Identity[], failOnUpdate?: number) => {
  const updates: Update[] = []
  const events: string[] = []
  let inFlight = 0
  let peak = 0

  const tracked = async <T>(label: string, work: () => T): Promise<T> => {
    events.push(label)
    inFlight += 1
    peak = Math.max(peak, inFlight)
    await nextMacrotask()
    inFlight -= 1
    return work()
  }

  const auth = {
    listAuthIdentities: async () => identities,
    retrieveAuthIdentity: (id: string) =>
      tracked(`retrieve:${id}`, () => {
        const identity = identities.find((candidate) => candidate.id === id)
        if (!identity) {
          throw new Error(`no identity ${id}`)
        }
        return identity
      }),
    updateAuthIdentities: (update: Update) =>
      tracked(`update:${update.id}`, () => {
        if (updates.length + 1 === failOnUpdate) {
          throw new Error("update failed")
        }
        updates.push(update)
        return update
      }),
  }
  const customer = {
    listCustomers: async () => [{ id: "cus_1", has_account: true, email: "a@example.com" }],
  }
  const services: Record<string, object> = { [Modules.AUTH]: auth, [Modules.CUSTOMER]: customer }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer

  return { container, updates, events, peak: () => peak }
}

const IDENTITIES: Identity[] = [
  { id: "auth_1", app_metadata: { customer_id: "cus_1" } },
  { id: "auth_2", app_metadata: { other: "x" } },
  { id: "auth_3", app_metadata: { customer_id: null, seller_id: "sel_1" } },
  { id: "auth_4", app_metadata: null },
]

describe("releaseCustomerAuthIdentities", () => {
  it("clears the customer key of each claimed identity one at a time, in order, and returns what it changed", async () => {
    const { container, updates, events, peak } = setup(IDENTITIES)

    const released = await releaseCustomerAuthIdentities(container, { customerId: "cus_1" })

    expect(released).toEqual([
      { authIdentityId: "auth_1", previousValue: "cus_1" },
      { authIdentityId: "auth_3", previousValue: null },
    ])
    expect(updates).toEqual([
      { id: "auth_1", app_metadata: null },
      { id: "auth_3", app_metadata: { seller_id: "sel_1" } },
    ])
    expect(events).toEqual(["update:auth_1", "update:auth_3"])
    expect(peak()).toBe(1)
  })

  it("rejects with the update's error and touches no identity after it", async () => {
    const identities: Identity[] = [
      { id: "auth_1", app_metadata: { customer_id: "cus_1" } },
      { id: "auth_2", app_metadata: { customer_id: "cus_1" } },
      { id: "auth_3", app_metadata: { customer_id: "cus_1" } },
    ]
    const { container, events } = setup(identities, 2)

    await expect(releaseCustomerAuthIdentities(container, { customerId: "cus_1" })).rejects.toThrow("update failed")
    expect(events).toEqual(["update:auth_1", "update:auth_2"])
  })
})

describe("restoreCustomerAuthIdentities", () => {
  it("puts each previous value back one identity at a time, in order", async () => {
    const { container, updates, events, peak } = setup(IDENTITIES)

    await restoreCustomerAuthIdentities(container, [
      { authIdentityId: "auth_2", previousValue: "cus_1" },
      { authIdentityId: "auth_4", previousValue: null },
    ])

    expect(updates).toEqual([
      { id: "auth_2", app_metadata: { other: "x", customer_id: "cus_1" } },
      { id: "auth_4", app_metadata: { customer_id: null } },
    ])
    expect(events).toEqual(["retrieve:auth_2", "update:auth_2", "retrieve:auth_4", "update:auth_4"])
    expect(peak()).toBe(1)
  })

  it("does nothing without released identities", async () => {
    const { container, events } = setup(IDENTITIES)

    await restoreCustomerAuthIdentities(container, undefined)
    await restoreCustomerAuthIdentities(container, [])

    expect(events).toEqual([])
  })
})
