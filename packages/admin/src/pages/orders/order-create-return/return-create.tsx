import { useNavigate } from "react-router-dom"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { toast } from "@medusajs/ui"

import { RouteFocusModal } from "../../../components/modals"
import { ReturnCreateForm } from "./components/return-create-form"

import { useOrder, useOrderPreview } from "../../../hooks/api/orders"
import { useInitiateReturn, useReturn } from "../../../hooks/api/returns"
import { DEFAULT_FIELDS } from "../order-detail/constants"
import { useRequiredParam } from "@mercurjs/dashboard-shared"

let IS_REQUEST_RUNNING = false

export const ReturnCreate = () => {
  const id = useRequiredParam("id")

  const navigate = useNavigate()
  const { t } = useTranslation()

  // The form warns when the return location has no stock level for an item.
  const { order } = useOrder(id, {
    fields: `${DEFAULT_FIELDS},*items.variant.inventory_items.inventory.location_levels`,
  })

  const { order: preview } = useOrderPreview(id, undefined, {})

  const [activeReturnId, setActiveReturnId] = useState<string>()

  const { mutateAsync: initiateReturn } = useInitiateReturn(id)

  const { return: activeReturn } = useReturn(activeReturnId ?? "", undefined, {
    enabled: !!activeReturnId,
  })

  useEffect(() => {
    async function run() {
      if (IS_REQUEST_RUNNING || !preview) {
        return
      }

      if (preview.order_change) {
        if (preview.order_change.change_type === "return_request") {
          setActiveReturnId(preview.order_change.return_id)
        } else {
          navigate(`/orders/${id}`, { replace: true })
          toast.error(t("orders.returns.activeChangeError"))
        }

        return
      }

      IS_REQUEST_RUNNING = true

      try {
        const { return: createdReturn } = await initiateReturn({ order_id: id })
        setActiveReturnId(createdReturn.id)
      } catch (e) {
        navigate(`/orders/${id}`, { replace: true })
        toast.error(e instanceof Error ? e.message : t("general.unknownError"))
      } finally {
        IS_REQUEST_RUNNING = false
      }
    }

    run()
  }, [
	preview,
	navigate,
	t,
	initiateReturn,
	id
])

  return (
    <RouteFocusModal data-testid="order-create-return-modal">
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("orders.returns.create")}</span>
      </RouteFocusModal.Title>
      {activeReturn && preview && order && (
        <ReturnCreateForm
          order={order}
          activeReturn={activeReturn}
          preview={preview}
        />
      )}
    </RouteFocusModal>
  )
}
