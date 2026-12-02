import { ReactNode, Children } from "react";
import { useLoaderData } from "react-router-dom";

import { WidgetZone, useLinkQuery, useRequiredParam } from "@mercurjs/dashboard-shared";
import { TwoColumnPageSkeleton } from "../../../components/common/skeleton";
import { TwoColumnPage } from "../../../components/layout/pages";
import { useProduct } from "../../../hooks/api/products";
import { ProductActiveEditSection } from "./components/product-active-edit-section";
import { ProductActiveRequestSection } from "./components/product-active-request-section";
import { ProductAttributeSection } from "./components/product-attribute-section";
import { ProductGeneralSection } from "./components/product-general-section";
import { ProductMediaSection } from "./components/product-media-section";
import { ProductOrganizationSection } from "./components/product-organization-section";
import { ProductVariantSection } from "./components/product-variant-section";
import { productLoader } from "./loader";
import { PRODUCT_DETAIL_QUERY } from "../constants";

const Root = ({ children }: { children?: ReactNode }) => {
  const initialData = useLoaderData<typeof productLoader>();

  const id = useRequiredParam("id");
  const query = useLinkQuery("product", PRODUCT_DETAIL_QUERY.fields);
  const { product, isLoading, isError, error } = useProduct(id, query, {
    initialData,
  });

  if (isLoading || !product) {
    return (
      <TwoColumnPageSkeleton
        mainSections={4}
        sidebarSections={3}
        showJSON
        showMetadata
      />
    );
  }

  if (isError) {
    throw error;
  }

  return Children.count(children) > 0 ? (
    <TwoColumnPage
      data={product}
      showJSON
      showMetadata
      metadataPermission="products:edit"
      data-testid="product-detail-page"
    >
      {children}
    </TwoColumnPage>
  ) : (
    <TwoColumnPage
      data={product}
      showJSON
      showMetadata
      metadataPermission="products:edit"
      data-testid="product-detail-page"
    >
      <TwoColumnPage.Main data-testid="product-detail-main">
        <WidgetZone id="product.detail.main" data={product}>
          <ProductActiveRequestSection product={product} />
          <ProductActiveEditSection product={product} />
          <ProductGeneralSection product={product} />
          <ProductMediaSection product={product} />
          <ProductVariantSection product={product} />
        </WidgetZone>
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar data-testid="product-detail-sidebar">
        <WidgetZone id="product.detail.side" data={product}>
          <ProductOrganizationSection product={product} />
          <ProductAttributeSection product={product} />
        </WidgetZone>
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  );
};

export const ProductDetailPage = Object.assign(Root, {
  Main: TwoColumnPage.Main,
  Sidebar: TwoColumnPage.Sidebar,
  MainActiveRequestSection: ProductActiveRequestSection,
  MainActiveEditSection: ProductActiveEditSection,
  MainGeneralSection: ProductGeneralSection,
  MainMediaSection: ProductMediaSection,
  MainAttributeSection: ProductAttributeSection,
  MainVariantSection: ProductVariantSection,
  SidebarOrganizationSection: ProductOrganizationSection,
});
