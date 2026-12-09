import { zodResolver } from "@hookform/resolvers/zod"
import type { AdminPromotion } from "@medusajs/types"
import type { HttpTypes } from "@mercurjs/types"
import { Button, RadioGroup, Select, Text, toast } from "@medusajs/ui"
import { useEffect } from "react"
import { useForm, useFormContext, useWatch } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import * as zod from "zod"
import { usePermissionGate } from "@mercurjs/dashboard-shared"
import { ConditionalTooltip } from "@components/common/conditional-tooltip"
import { Form } from "@components/common/form"
import { RouteDrawer, useRouteModal } from "@components/modals"
import { KeyboundForm } from "@components/utilities/keybound-form"
import { useUpdatePromotion } from "@hooks/api/promotions"
import { CreateCampaignFormFields } from "../../../../campaigns/common/components/create-campaign-form-fields"
import { CampaignDetails } from "./campaign-details"
import { openDiscountReferencePrompt } from "../../../../../lib/discount-reference-bridge"

type EditPromotionFormProps = {
  promotion: AdminPromotion
  campaigns: HttpTypes.VendorCampaign[]
}

const EditPromotionSchema = zod.object({
  campaign_id: zod.string().optional().nullable(),
  campaign_choice: zod.enum(["none", "existing"]).optional(),
})

type CampaignFieldValues = {
  campaign_id?: string | null
  campaign_choice?: "none" | "existing" | "new"
}

// Shared by the promotion create form and the edit-campaign drawer, which both
// render it inside their RHF provider.
export const AddCampaignPromotionFields = ({
  campaigns,
  withNewCampaign = true,
}: {
  campaigns: HttpTypes.VendorCampaign[]
  withNewCampaign?: boolean
}) => {
  const { t } = useTranslation()
  const { control } = useFormContext<CampaignFieldValues>()
  const campaignsGate = usePermissionGate("campaigns:view")
  const watchCampaignId = useWatch({
    control,
    name: "campaign_id",
  })

  const watchCampaignChoice = useWatch({
    control,
    name: "campaign_choice",
  })

  const selectedCampaign = campaigns.find((c) => c.id === watchCampaignId)

  return (
    <div className="flex flex-col gap-y-8">
      <Form.Field
        control={control}
        name="campaign_choice"
        render={({ field }) => {
          return (
            <Form.Item>
              <Form.Label>{t("promotions.fields.campaign")}</Form.Label>

              <Form.Control>
                <RadioGroup
                  className="grid grid-cols-1 gap-3"
                  {...field}
                  value={field.value}
                  onValueChange={field.onChange}
                >
                  <RadioGroup.ChoiceBox
                    value={"none"}
                    label={t("promotions.form.campaign.none.title")}
                    description={t("promotions.form.campaign.none.description")}
                  />

                  <RadioGroup.ChoiceBox
                    value={"existing"}
                    label={t("promotions.form.campaign.existing.title")}
                    description={t(
                      "promotions.form.campaign.existing.description"
                    )}
                  />

                  {withNewCampaign && (
                    <RadioGroup.ChoiceBox
                      value={"new"}
                      label={t("promotions.form.campaign.new.title")}
                      description={t(
                        "promotions.form.campaign.new.description"
                      )}
                    />
                  )}
                </RadioGroup>
              </Form.Control>

              <Form.ErrorMessage />
            </Form.Item>
          )
        }}
      />

      {watchCampaignChoice === "existing" && (
        <Form.Field
          control={control}
          name="campaign_id"
          render={({ field: { onChange, ref, value, ...field } }) => {
            return (
              <Form.Item>
                <Form.Label>
                  {t("promotions.form.campaign.existing.title")}
                </Form.Label>

                <ConditionalTooltip
                  showTooltip={campaignsGate.denied}
                  content={campaignsGate.tooltip}
                >
                  <div>
                <Form.Control>
                  <Select
                    onValueChange={onChange}
                    {...field}
                    value={value ?? ""}
                    disabled={campaignsGate.denied}
                  >
                    <Select.Trigger ref={ref}>
                      <Select.Value />
                    </Select.Trigger>

                    <Select.Content>
                      {!campaigns.length && (
                        <div className="flex h-[120px] flex-col items-center justify-center gap-2 p-2">
                          <span className="txt-small text-ui-fg-subtle font-medium">
                            {t(
                              "promotions.form.campaign.existing.placeholder.title"
                            )}
                          </span>
                          <span className="txt-small text-ui-fg-muted">
                            {t(
                              "promotions.form.campaign.existing.placeholder.desc"
                            )}
                          </span>
                        </div>
                      )}
                      {campaigns.map((c) => (
                        <Select.Item key={c.id} value={c.id}>
                          {c.name?.toUpperCase()}
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </Form.Control>
                  </div>
                </ConditionalTooltip>

                <Text
                  size="small"
                  leading="compact"
                  className="text-ui-fg-subtle"
                >
                  <Trans
                    t={t}
                    i18nKey="campaigns.fields.campaign_id.hint"
                    components={[<br key="break" />]}
                  />
                </Text>
                <Form.ErrorMessage />
              </Form.Item>
            )
          }}
        />
      )}

      {watchCampaignChoice === "new" && (
        <CreateCampaignFormFields syncPromotionCurrency />
      )}

      <CampaignDetails campaign={selectedCampaign} />
    </div>
  )
}

export const AddCampaignPromotionForm = ({
  promotion,
  campaigns,
}: EditPromotionFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { campaign } = promotion

  const originalId = campaign?.id

  const form = useForm<zod.infer<typeof EditPromotionSchema>>({
    defaultValues: {
      campaign_id: campaign?.id,
      campaign_choice: campaign?.id ? "existing" : "none",
    },
    resolver: zodResolver(EditPromotionSchema),
  })

  const { setValue } = form

  const { mutate, isPending } = useUpdatePromotion(promotion.id)
  const handleSubmit = form.handleSubmit((data) => {
    mutate(
      { campaign_id: data.campaign_id },
      {
        onSuccess: () => {
          toast.success(t("promotions.campaign.edit.successToast"))
          handleSuccess()
        },
        onError: (e) => {
          if (openDiscountReferencePrompt(e)) {
            return
          }
          toast.error(e.message)
        },
      }
    )
  })

  const watchCampaignChoice = useWatch({
    control: form.control,
    name: "campaign_choice",
  })

  useEffect(() => {
    if (watchCampaignChoice === "none") {
      setValue("campaign_id", null)
    }

    if (watchCampaignChoice === "existing") {
      setValue("campaign_id", originalId)
    }
  }, [watchCampaignChoice, setValue, originalId])

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex size-full flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="size-full overflow-auto">
          <AddCampaignPromotionFields
            campaigns={campaigns}
            withNewCampaign={false}
          />
        </RouteDrawer.Body>

        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>

            <Button size="small" type="submit" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
