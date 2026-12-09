import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Prompt } from "@medusajs/ui"

import { discountReferenceBridge } from "../../../lib/discount-reference-bridge"

type PromptState = {
  open: boolean
  message: string
}

/**
 * Single globally-mounted instance (see `Shell`). Discount flows open it via
 * `openDiscountReferencePrompt(error)` when the server refuses a discount
 * because a product lacks ten days of price history. The list of products,
 * missing days and earliest start dates is the server's text, shown as-is.
 */
export const DiscountReferencePromptMount = () => {
  const { t } = useTranslation()
  const [state, setState] = useState<PromptState>({ open: false, message: "" })

  useEffect(() => {
    return discountReferenceBridge.subscribeOpenRequest((message) =>
      setState({ open: true, message })
    )
  }, [])

  const handleOpenChange = (open: boolean): void => {
    setState((prev) => ({ ...prev, open }))
  }

  return (
    <Prompt
      open={state.open}
      onOpenChange={handleOpenChange}
      variant="confirmation"
    >
      <Prompt.Content
        className="max-w-[520px]"
        data-testid="discount-reference-prompt"
      >
        <Prompt.Header>
          <Prompt.Title>{t("discountReference.title")}</Prompt.Title>
          <Prompt.Description asChild>
            <div className="flex flex-col gap-y-3">
              <span>{t("discountReference.description")}</span>
              <span
                className="text-ui-fg-base max-h-[50vh] overflow-y-auto whitespace-pre-line"
                data-testid="discount-reference-prompt-message"
              >
                {state.message}
              </span>
            </div>
          </Prompt.Description>
        </Prompt.Header>
        <Prompt.Footer>
          <Prompt.Action type="button" data-testid="discount-reference-prompt-ok">
            {t("actions.ok")}
          </Prompt.Action>
        </Prompt.Footer>
      </Prompt.Content>
    </Prompt>
  )
}
