import { ReactNode, Children } from "react"
import { useLoaderData } from "react-router-dom"

import { PermissionGuard, WidgetZone, useRequiredParam } from "@mercurjs/dashboard-shared"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useProductTag } from "../../../hooks/api"

import { ProductTagGeneralSection } from "./components/product-tag-general-section"
import { ProductTagProductSection } from "./components/product-tag-product-section"
import { productTagLoader } from "./loader"

const Root = ({ children }: { children?: ReactNode }) => {
  const id = useRequiredParam("id")

  const initialData = useLoaderData<typeof productTagLoader>()

  const { product_tag, isPending, isError, error } = useProductTag(
    id,
    undefined,
    {
      initialData,
    }
  )

  if (isPending || !product_tag) {
    return <SingleColumnPageSkeleton showJSON sections={2} />
  }

  if (isError) {
    throw error
  }

  return Children.count(children) > 0 ? (
    <SingleColumnPage showJSON showMetadata metadataPermission="product_tags:edit" data={product_tag}>
      {children}
    </SingleColumnPage>
  ) : (
    <SingleColumnPage showJSON showMetadata metadataPermission="product_tags:edit" data={product_tag}>
      <WidgetZone id="product-tags.detail.main" data={product_tag}>
        <ProductTagGeneralSection productTag={product_tag} />
        <PermissionGuard permission="products:view">
          <ProductTagProductSection productTag={product_tag} />
        </PermissionGuard>
      </WidgetZone>
    </SingleColumnPage>
  )
}

export const ProductTagDetailPage = Object.assign(Root, {
  GeneralSection: ProductTagGeneralSection,
  ProductSection: ProductTagProductSection,
})
