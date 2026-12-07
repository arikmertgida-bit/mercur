// Route: /products/:id/attributes/:attribute_id/edit
import { Heading, toast } from "@medusajs/ui";
import { useTranslation } from "react-i18next";

import {
  EditAttributeForm,
  isForbidden,
  ProductAttributeBatchPayload,
  RouteDrawer,
  SectionNoAccess,
  useLinkQuery,
  useRequiredParam,
} from "@mercurjs/dashboard-shared";
import { MercurFeatureFlags } from "@mercurjs/types/feature-flags";

import { useFeatureFlags } from "@hooks/api";
import { useBatchProductAttributes, useProduct } from "@hooks/api/products";
import { useProductAttribute } from "@hooks/api/product-attributes";
import { PRODUCT_DETAIL_QUERY } from "../../../../common/constants";

export const Component = () => {
  const id = useRequiredParam("id");
  const attribute_id = useRequiredParam("attribute_id");
  const { t } = useTranslation();

  const query = useLinkQuery("product", PRODUCT_DETAIL_QUERY.fields);
  const { product, isLoading, isError, error } = useProduct(id, query);

  const attached = product?.attributes?.find((a) => a.id === attribute_id);

  const {
    product_attribute: catalogAttribute,
    isLoading: isCatalogLoading,
    isError: isCatalogError,
    error: catalogError,
  } = useProductAttribute(attribute_id, undefined, {
    enabled: !!attribute_id && !isLoading && !attached,
  });

  const { feature_flags } = useFeatureFlags();
  const isProductRequestEnabled =
    !!feature_flags?.[MercurFeatureFlags.PRODUCT_REQUEST];

  const { mutateAsync, isPending } = useBatchProductAttributes(id);

  const forbidden = isForbidden(error) || isForbidden(catalogError);

  if (isError && !forbidden) {
    throw error;
  }
  if (isCatalogError && !forbidden) {
    throw catalogError;
  }

  const fallbackAttribute = catalogAttribute
    ? {
        id: catalogAttribute.id,
        name: catalogAttribute.name,
        handle: catalogAttribute.handle ?? null,
        type: catalogAttribute.type,
        is_variant_axis: !!catalogAttribute.is_variant_axis,
        is_required: !!catalogAttribute.is_required,
        is_scoped: false,
        values: [],
        all_values: (catalogAttribute.values ?? []).map(
          (v: { id: string; name: string }) => ({
            id: v.id,
            name: v.name,
          }),
        ),
      }
    : undefined;

  const attribute = attached ?? fallbackAttribute;
  const isAttached = !!attached;

  const ready =
    !isLoading && !!product && !!attribute && (!!attached || !isCatalogLoading);

  // EditAttributeForm closes the drawer only when this resolves, so a refused
  // save is shown here and rethrown to keep the drawer open.
  const onSubmit = async (payload: ProductAttributeBatchPayload) => {
    try {
      await mutateAsync(payload);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("general.unknownError"),
      );
      throw error;
    }

    toast.success(
      isProductRequestEnabled
        ? t("products.edit.requestSuccessToast")
        : t("products.edit.attributes.updateSuccessToast"),
    );
  };

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("products.editAttribute")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="sr-only">
          {t("products.editAttributeHint")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {forbidden ? (
        <RouteDrawer.Body>
          <SectionNoAccess className="" />
        </RouteDrawer.Body>
      ) : (
        ready && (
          <EditAttributeForm
            attribute={attribute}
            isAttached={isAttached}
            isPending={isPending}
            onSubmit={onSubmit}
          />
        )
      )}
    </RouteDrawer>
  );
};
