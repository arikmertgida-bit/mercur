import { ReactNode, Children } from "react";
import { useLoaderData } from "react-router-dom";

import { useProductVariant } from "../../../hooks/api/products";

import { WidgetZone, useRequiredParam } from "@mercurjs/dashboard-shared";
import { TwoColumnPageSkeleton } from "../../../components/common/skeleton";
import { TwoColumnPage } from "../../../components/layout/pages";
import { VariantGeneralSection } from "./components/variant-general-section";
import { variantLoader } from "./loader";

const Root = ({ children }: { children?: ReactNode }) => {
  const initialData = useLoaderData<typeof variantLoader>();

  const id = useRequiredParam("id");

  const variant_id = useRequiredParam("variant_id");
  const { variant, isLoading, isError, error } = useProductVariant(
    id,
    variant_id,
    { fields: "*options,*options.option" },
    {
      initialData,
    },
  );

  if (isLoading || !variant) {
    return (
      <TwoColumnPageSkeleton
        mainSections={1}
        sidebarSections={0}
        showJSON
        showMetadata
      />
    );
  }

  if (isError) {
    throw error;
  }

  return Children.count(children) > 0 ? (
    <TwoColumnPage data={variant} showJSON showMetadata metadataPermission="products:edit" hasOutlet>
      {children}
    </TwoColumnPage>
  ) : (
    <TwoColumnPage data={variant} showJSON showMetadata metadataPermission="products:edit" hasOutlet>
      <TwoColumnPage.Main>
        <WidgetZone id="product-variants.detail.main" data={variant}>
          <VariantGeneralSection variant={variant} />
        </WidgetZone>
      </TwoColumnPage.Main>
      <TwoColumnPage.Sidebar>
        <WidgetZone id="product-variants.detail.side" data={variant}>
          {null}
        </WidgetZone>
      </TwoColumnPage.Sidebar>
    </TwoColumnPage>
  );
};

export const ProductVariantDetailPage = Object.assign(Root, {
  Main: TwoColumnPage.Main,
  Sidebar: TwoColumnPage.Sidebar,
  MainGeneralSection: VariantGeneralSection,
});
