import { ApplicationMethodTargetTypeValues } from "@medusajs/types";
import type { HttpTypes } from "@mercurjs/types";
import { Input } from "@medusajs/ui";
import { useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useEffect, useRef } from "react";

import { Form } from "../../../../../../components/common/form";
import { Combobox } from "../../../../../../components/inputs/combobox";
import { useCurrentSeller } from "../../../../../../hooks/api/sellers";
import { useComboboxData } from "../../../../../../hooks/use-combobox-data";
import { sdk } from "../../../../../../lib/client";

import { PromotionRuleScope, PromotionRulesFormValues } from "../../form-values";

type PromotionRuleField = {
  attribute: string;
};

type RuleValueFormFieldType = {
  identifier?: string;
  scope: PromotionRuleScope;
  index: number;
  fieldRule: PromotionRuleField;
  attributes: HttpTypes.VendorRuleAttributeOption[];
  ruleType: "rules" | "target-rules" | "buy-rules";
  applicationMethodTargetType: ApplicationMethodTargetTypeValues | undefined;
};

const buildFilters = (attribute?: string, currencyCode?: string) => {
  if (!attribute || !currencyCode) {
    return {};
  }

  if (attribute === "currency_code") {
    return {
      value: [currencyCode],
    };
  }

  return {};
};

export const RuleValueFormField = ({
  identifier,
  scope,
  index,
  fieldRule,
  attributes,
  ruleType,
  applicationMethodTargetType,
}: RuleValueFormFieldType) => {
  const { t } = useTranslation();
  const { control, setValue } = useFormContext<PromotionRulesFormValues>();
  const name: `${PromotionRuleScope}.${number}.values` = `${scope}.${index}.values`;
  const operator: `${PromotionRuleScope}.${number}.operator` = `${scope}.${index}.operator`;

  const attribute = attributes?.find(
    (attr) => attr.value === fieldRule.attribute,
  );

  const { currency_code, isPending: isSellerLoading } = useCurrentSeller();

  const watchValue = useWatch({
    control,
    name,
  });

  const comboboxData = useComboboxData({
    queryFn: async (params) => {
      return await sdk.vendor.promotions.ruleValueOptions.$ruleType.$ruleAttributeId.query(
        {
          limit: params?.limit ?? 100,
          offset: params?.offset ?? 0,
          $ruleType: ruleType,
          // Only runs once an attribute is picked (see `enabled`).
          $ruleAttributeId: attribute?.id ?? "",
          ...params,
          ...buildFilters(attribute?.id, currency_code),
          ...(applicationMethodTargetType && {
            application_method_target_type: applicationMethodTargetType,
          }),
        },
      );
    },
    enabled:
      !!attribute?.id &&
      ["select", "multiselect"].includes(attribute.field_type) &&
      !isSellerLoading,
    getOptions: (data) => data.values,
    queryKey: ["rule-value-options", ruleType, attribute?.id],
    // Number values belong to number fields, which never render the combobox.
    defaultValue: typeof watchValue === "number" ? String(watchValue) : watchValue,
    defaultValueKey: "value",
  });

  const watchOperator = useWatch({
    control,
    name: operator,
  });

  const prevOperatorRef = useRef(watchOperator);

  useEffect(() => {
    // Skip if operator hasn't actually changed (e.g. initial load from API).
    // The old dirty-fields check was unreliable because `replace()` in
    // useFieldArray marks all fields as dirty, causing values to be wiped
    // on initial render when editing existing rules.
    if (prevOperatorRef.current === watchOperator) {
      return;
    }

    prevOperatorRef.current = watchOperator;

    if (watchOperator === "eq") {
      setValue(name, "");
    } else {
      setValue(name, []);
    }
  }, [watchOperator, setValue, name]);

  return (
    <Form.Field
      key={`${identifier}.${scope}.${name}-${fieldRule.attribute}`}
      name={name}
      render={({ field: { onChange, ref, ...field } }) => {
        if (attribute?.field_type === "number") {
          return (
            <Form.Item className="basis-1/2">
              <Form.Control>
                <Input
                  {...field}
                  type="number"
                  onChange={onChange}
                  className="bg-ui-bg-base"
                  ref={ref}
                  min={1}
                  disabled={!fieldRule.attribute}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          );
        } else if (attribute?.field_type === "text") {
          return (
            <Form.Item className="basis-1/2">
              <Form.Control>
                <Input
                  {...field}
                  ref={ref}
                  onChange={onChange}
                  className="bg-ui-bg-base"
                  disabled={!fieldRule.attribute}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          );
        } else {
          return (
            <Form.Item className="basis-1/2">
              <Form.Control>
                <Combobox
                  {...field}
                  {...comboboxData}
                  ref={ref}
                  placeholder={
                    watchOperator === "eq"
                      ? t("labels.selectValue")
                      : t("labels.selectValues")
                  }
                  disabled={!watchOperator}
                  onChange={onChange}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          );
        }
      }}
    />
  );
};
