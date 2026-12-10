import { LoaderOptions, IMedusaInternalService } from "@medusajs/framework/types"
import { forEachInSequence, STEP } from "@mercurjs/core/utils/sequential"
import { FilterRule } from "../models/filter-rule"

const BUILTIN_RULES = [
  {
    match_type: "regex" as const,
    pattern: "[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}",
    description: "Blocks email addresses to keep communication on-platform",
    is_builtin: true,
    is_enabled: true,
  },
  {
    match_type: "regex" as const,
    pattern: "(?:\\+\\d{1,3}[-.\\s]?)?(?:\\(?\\d{2,4}\\)?[-.\\s]?)?\\d{3,4}[-.\\s]?\\d{4,}",
    description: "Blocks phone numbers to keep communication on-platform",
    is_builtin: true,
    is_enabled: true,
  },
  {
    match_type: "regex" as const,
    pattern: "https?://[^\\s]+|www\\.[^\\s]+",
    description: "Blocks URLs and links to prevent spam and phishing",
    is_builtin: true,
    is_enabled: true,
  },
]

type CreateBuiltinFilterRuleInput = (typeof BUILTIN_RULES)[number]

export default async function seedBuiltinRules({
  container,
}: LoaderOptions): Promise<void> {
  const service = container.resolve<IMedusaInternalService<typeof FilterRule>>(
    "filterRuleService"
  )

  await forEachInSequence(BUILTIN_RULES, async (rule) => {
    try {
      const [, count] = await service.listAndCount({
        pattern: rule.pattern,
        is_builtin: true,
      }, { take: 1 })

      if (count === 0) {
        await service.create(rule satisfies CreateBuiltinFilterRuleInput)
      }
    } catch {
      // Skip if already seeded
    }
    return STEP.continue
  })
}
