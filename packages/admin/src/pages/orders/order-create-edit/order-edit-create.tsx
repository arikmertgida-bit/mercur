import { toast } from "@medusajs/ui"
import { useEffect } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { RouteFocusModal } from "../../../components/modals"
import { useOrder, useOrderPreview } from "../../../hooks/api/orders"
import { DEFAULT_FIELDS } from "../order-detail/constants"
import { OrderEditCreateForm } from "./components/order-edit-create-form"
import { useCreateOrderEdit } from "../../../hooks/api/order-edits"
import { useRequiredParam } from "@mercurjs/dashboard-shared"

let IS_REQUEST_RUNNING = false

export const OrderEditCreate = () => {
  const id = useRequiredParam("id")
  const navigate = useNavigate()
  const { t } = useTranslation()

  const { order } = useOrder(id, {
    fields: DEFAULT_FIELDS,
  })

  const { order: preview } = useOrderPreview(id)
  const { mutateAsync: createOrderEdit } = useCreateOrderEdit(id)

  useEffect(() => {
    async function run() {
      if (IS_REQUEST_RUNNING || !preview) {
        return
      }

      if (preview.order_change) {
        if (preview.order_change.change_type !== "edit") {
          navigate(`/orders/${preview.id}`, { replace: true })
          toast.error(t("orders.edits.activeChangeError"))
        }

        return
      }

      IS_REQUEST_RUNNING = true

      try {
        await createOrderEdit({
          order_id: preview.id,
        })
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t("general.unknownError"))
        navigate(`/orders/${preview.id}`, { replace: true })
      } finally {
        IS_REQUEST_RUNNING = false
      }
    }

    run()
  }, [
	preview,
	createOrderEdit,
	navigate,
	t
])

  return (
    <RouteFocusModal data-testid="order-edit-create-modal">
      <RouteFocusModal.Title asChild>
        <span className="sr-only">{t("orders.edits.create")}</span>
      </RouteFocusModal.Title>
      {preview && order && (
        <OrderEditCreateForm order={order} preview={preview} />
      )}
    </RouteFocusModal>
  )
}
