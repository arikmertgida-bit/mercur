import { ReactNode, Children } from "react"
import { useLoaderData } from "react-router-dom"

import { PermissionGuard, WidgetZone, useRequiredParam } from "@mercurjs/dashboard-shared"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useSalesChannel } from "../../../hooks/api/sales-channels"
import { SalesChannelGeneralSection } from "./components/sales-channel-general-section"
import { SalesChannelProductSection } from "./components/sales-channel-product-section"
import { salesChannelLoader } from "./loader"

const Root = ({ children }: { children?: ReactNode }) => {
  const initialData = useLoaderData<typeof salesChannelLoader>()

  const id = useRequiredParam("id")
  const { sales_channel, isPending: isLoading } = useSalesChannel(id, {
    initialData,
  })

  if (isLoading || !sales_channel) {
    return <SingleColumnPageSkeleton sections={2} showJSON showMetadata />
  }

  return Children.count(children) > 0 ? (
    <SingleColumnPage showJSON showMetadata metadataPermission="sales_channels:edit" data={sales_channel}>
      {children}
    </SingleColumnPage>
  ) : (
    <SingleColumnPage showJSON showMetadata metadataPermission="sales_channels:edit" data={sales_channel}>
      <WidgetZone id="sales-channels.detail.main" data={sales_channel}>
        <SalesChannelGeneralSection salesChannel={sales_channel} />
        <PermissionGuard permission="products:view">
          <SalesChannelProductSection salesChannel={sales_channel} />
        </PermissionGuard>
      </WidgetZone>
    </SingleColumnPage>
  )
}

export const SalesChannelDetailPage = Object.assign(Root, {
  GeneralSection: SalesChannelGeneralSection,
  ProductSection: SalesChannelProductSection,
})
