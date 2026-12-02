import { ReactNode, Children } from "react"
import { useLoaderData } from "react-router-dom"

import { PermissionGuard, WidgetZone, useRequiredParam } from "@mercurjs/dashboard-shared"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { useProductType } from "../../../hooks/api/product-types"

import { ProductTypeGeneralSection } from "./components/product-type-general-section"
import { ProductTypeProductSection } from "./components/product-type-product-section"
import { productTypeLoader } from "./loader"

const Root = ({ children }: { children?: ReactNode }) => {
  const id = useRequiredParam("id")
  const initialData = useLoaderData<typeof productTypeLoader>()

  const { product_type, isPending, isError, error } = useProductType(
    id,
    undefined,
    {
      initialData,
    }
  )

  if (isPending || !product_type) {
    return <SingleColumnPageSkeleton sections={2} showJSON showMetadata />
  }

  if (isError) {
    throw error
  }

  return Children.count(children) > 0 ? (
    <SingleColumnPage showJSON showMetadata metadataPermission="product_types:edit" data={product_type}>
      {children}
    </SingleColumnPage>
  ) : (
    <SingleColumnPage showJSON showMetadata metadataPermission="product_types:edit" data={product_type}>
      <WidgetZone id="product-types.detail.main" data={product_type}>
        <ProductTypeGeneralSection productType={product_type} />
        <PermissionGuard permission="products:view">
          <ProductTypeProductSection productType={product_type} />
        </PermissionGuard>
      </WidgetZone>
    </SingleColumnPage>
  )
}

export const ProductTypeDetailPage = Object.assign(Root, {
  GeneralSection: ProductTypeGeneralSection,
  ProductSection: ProductTypeProductSection,
})
