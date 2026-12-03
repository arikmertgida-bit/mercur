import i18n from "i18next";
import * as zod from "zod";

/**
 * An amount the value inputs report: a number, or null/undefined/NaN when the
 * field is empty. The form holds the input; the schema output is a number or
 * undefined (empty), which addCommissionValueIssues then reports.
 */
export const optionalAmount = zod
  .union([zod.number(), zod.nan()])
  .nullish()
  .transform((val): number | undefined =>
    val === null || val === undefined || Number.isNaN(val) ? undefined : val
  );

type CommissionValueInput = {
  type: "percentage" | "fixed";
  value?: number;
  fixedValues?: Record<string, number | undefined>;
  currencies?: string[];
};

export const addCommissionValueIssues = (
  ctx: zod.RefinementCtx,
  { type, value, fixedValues, currencies = [] }: CommissionValueInput
) => {
  if (type === "percentage") {
    if (value === undefined || Number.isNaN(value)) {
      ctx.addIssue({
        code: zod.ZodIssueCode.custom,
        path: ["value"],
        message: i18n.t("commissions.validation.value"),
      });
    }
    return;
  }

  currencies.forEach((code) => {
    const amount = fixedValues?.[code];
    if (amount === undefined || Number.isNaN(amount)) {
      ctx.addIssue({
        code: zod.ZodIssueCode.custom,
        path: ["fixed_values", code],
        message: i18n.t("commissions.validation.value"),
      });
    }
  });
};
