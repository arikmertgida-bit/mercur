import crypto from "node:crypto"

import { IPromotionModuleService } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { generateUniquePromotionCode } from "../generate-unique-promotion-code"

const suffixes = (values: string[]): void => {
  const queue = [...values]
  jest.spyOn(crypto, "randomBytes").mockImplementation(() => Buffer.from(queue.shift() ?? "00000000", "hex"))
}

const promotionModuleWith = (taken: string[]) => {
  const asked: string[] = []
  let inFlight = 0
  let peak = 0
  const listPromotions = jest.fn(async ({ code }: { code: string }) => {
    asked.push(code)
    inFlight += 1
    peak = Math.max(peak, inFlight)
    await new Promise((resolve) => setImmediate(resolve))
    inFlight -= 1
    return taken.includes(code) ? [{ id: `promo_${code}`, code }] : []
  })
  return {
    service: { listPromotions } as unknown as IPromotionModuleService,
    asked,
    peak: () => peak,
  }
}

describe("generateUniquePromotionCode", () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it("returns the first candidate that is neither reserved in the batch nor in the database, asking one at a time", async () => {
    suffixes(["000000aa", "000000bb", "000000cc", "000000dd"])
    const { service, asked, peak } = promotionModuleWith(["SEL-000000BB"])

    const code = await generateUniquePromotionCode(service, "SEL", new Set(["SEL-000000AA"]))

    expect(code).toBe("SEL-000000CC")
    expect(asked).toEqual(["SEL-000000BB", "SEL-000000CC"])
    expect(peak()).toBe(1)
  })

  it("gives up after 8 candidates with an unexpected-state error", async () => {
    const candidates = Array.from({ length: 9 }, (_, index) => `0000000${index}`)
    suffixes(candidates)
    const { service, asked } = promotionModuleWith(candidates.map((suffix) => `SEL-${suffix.toUpperCase()}`))

    const outcome = generateUniquePromotionCode(service, "SEL")

    await expect(outcome).rejects.toBeInstanceOf(MedusaError)
    await expect(outcome).rejects.toMatchObject({ type: MedusaError.Types.UNEXPECTED_STATE })
    expect(asked).toHaveLength(8)
  })

  it("counts a reserved candidate as an attempt without asking the database", async () => {
    suffixes(Array.from({ length: 8 }, () => "000000aa"))
    const { service, asked } = promotionModuleWith([])

    await expect(generateUniquePromotionCode(service, "SEL", new Set(["SEL-000000AA"]))).rejects.toBeInstanceOf(
      MedusaError
    )
    expect(asked).toEqual([])
  })

  it("carries a database error out as is", async () => {
    suffixes(["000000aa"])
    const boom = new Error("db down")
    const service = { listPromotions: jest.fn().mockRejectedValue(boom) } as unknown as IPromotionModuleService

    await expect(generateUniquePromotionCode(service, "SEL")).rejects.toBe(boom)
  })
})
