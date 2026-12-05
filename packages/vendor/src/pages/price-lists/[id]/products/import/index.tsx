import { useRequiredParam } from "@mercurjs/dashboard-shared"
import { Heading } from "@medusajs/ui"
import { ReactElement } from "react"
import { useTranslation } from "react-i18next"

import { RouteDrawer } from "@components/modals"

import { PriceListImportForm } from "./price-list-import-form"

export const Component = (): ReactElement => {
  const { t } = useTranslation()
  const id = useRequiredParam("id")

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("priceLists.products.import.header")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description>
          {t("priceLists.products.import.description")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      <PriceListImportForm priceListId={id} />
    </RouteDrawer>
  )
}
