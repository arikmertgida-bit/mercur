import { HttpTypes } from "@medusajs/types";
import { Button, toast } from "@medusajs/ui";
import { ReactNode, useEffect, useMemo, Children } from "react";
import { FieldErrors, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { TFunction } from "i18next";
import { isForbidden, useCan } from "@mercurjs/dashboard-shared";
import {
  RouteFocusModal,
  useRouteModal,
} from "../../../../../components/modals";
import {
  type FooterRenderProps,
  TabbedForm,
} from "../../../../../components/tabbed-form/tabbed-form";
import { useCreateProduct } from "../../../../../hooks/api/products";
import { useRegions } from "../../../../../hooks/api";
import { sdk } from "../../../../../lib/client";
import {
  getProductCreateFormDefaults,
  ProductCreateSchema,
} from "../../constants";
import { ProductCreateSchemaType } from "../../types";
import {
  normalizeProductFormValues,
  subscribeVariantsToAttributes,
} from "../../utils";
import {
  collectFormErrors,
  FormErrorEntry,
  FormErrorList,
} from "../../../common/components/form-error-list";
import { ProductCreateAttributesForm } from "../product-create-attributes-form";
import { ProductCreateDetailsForm } from "../product-create-details-form";
import { ProductCreateOrganizeForm } from "../product-create-organize-form";
import { ProductCreateVariantsForm } from "../product-create-variants-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { DeepPartial } from "react-hook-form";

const SAVE_DRAFT_BUTTON = "save-draft-button";

// Set by the schema on `variants` when every variant is deselected; the
// details tab matches on it, so it stays a code and is only named here.
const NO_VARIANTS_ERROR = "invalid_length";

const FIELD_LABEL_KEYS: Record<string, string> = {
  title: "products.fields.title.label",
  subtitle: "products.fields.subtitle.label",
  handle: "products.fields.handle.label",
  description: "products.fields.description.label",
  media: "products.media.label",
  type_id: "products.fields.type.label",
  collection_id: "products.fields.collection.label",
  category_id: "fields.category",
  seller_id: "fields.store",
  tags: "products.fields.tags.label",
  origin_country: "products.fields.countryOrigin.label",
  shipping_profile_id: "products.fields.shipping_profile.label",
  attributes: "products.create.tabs.attributes",
  variants: "products.fields.variants.label",
};

const getErrorLabel = (
  { path }: FormErrorEntry,
  values: ProductCreateSchemaType,
  t: TFunction,
): string => {
  const [field = "", index] = path;
  const position = Number(index);

  if (field === "attributes" && Number.isInteger(position)) {
    const title = values.attributes?.[position]?.title;
    if (title) return title;
  }

  if (field === "variants" && Number.isInteger(position)) {
    const title = values.variants[position]?.title;
    if (title) return title;
  }

  const key = FIELD_LABEL_KEYS[field];
  return key ? t(key) : field;
};

const showFormErrors = (
  errors: FieldErrors<ProductCreateSchemaType>,
  values: ProductCreateSchemaType,
  t: TFunction,
): void => {
  const lines = collectFormErrors(errors).map((entry) => ({
    id: entry.path.join("."),
    label: getErrorLabel(entry, values, t),
    message:
      entry.message === NO_VARIANTS_ERROR
        ? t("products.create.errors.variants")
        : entry.message,
  }));

  toast.error(t("products.create.errors.formIncomplete"), {
    description: (
      <FormErrorList
        lines={lines}
        moreLabel={(count) => t("general.plusCountMore", { count })}
      />
    ),
  });
};

type UploadedMedia = {
  id: string;
  url: string;
  isThumbnail: boolean;
  file: null;
};

const toUploadedMedia = (
  files: HttpTypes.AdminFile[],
  isThumbnail: boolean,
): UploadedMedia[] =>
  files.map((file) => ({ id: file.id, url: file.url, isThumbnail, file: null }));

type ProductCreateFormProps = {
  children?: ReactNode;
  schema?: typeof ProductCreateSchema;
  defaultValues?: DeepPartial<ProductCreateSchemaType>;
};

const ProductCreateFooter = ({
  isLastTab,
  onNext,
  isLoading,
}: FooterRenderProps): ReactNode => {
  const { t } = useTranslation();

  return (
    <div
      className="flex items-center justify-end gap-x-2"
      data-testid="product-create-form-footer-actions"
    >
      <RouteFocusModal.Close asChild>
        <Button
          variant="secondary"
          size="small"
          data-testid="product-create-form-cancel-button"
        >
          {t("actions.cancel")}
        </Button>
      </RouteFocusModal.Close>
      <Button
        data-name={SAVE_DRAFT_BUTTON}
        variant="secondary"
        size="small"
        type="submit"
        isLoading={isLoading}
        className="whitespace-nowrap"
        data-testid="product-create-form-save-draft-button"
      >
        {t("actions.saveAsDraft")}
      </Button>
      {isLastTab ? (
        <Button
          data-name="publish-button"
          key="submit-button"
          type="submit"
          variant="primary"
          size="small"
          isLoading={isLoading}
          data-testid="product-create-form-publish-button"
        >
          {t("actions.publish")}
        </Button>
      ) : (
        <Button
          key="next-button"
          type="button"
          variant="primary"
          size="small"
          onClick={() => onNext()}
          data-testid="product-create-form-continue-button"
        >
          {t("actions.continue")}
        </Button>
      )}
    </div>
  );
};

const renderFooter = (footerProps: FooterRenderProps): ReactNode => (
  <ProductCreateFooter {...footerProps} />
);

export const ProductCreateForm = ({
  children,
  schema,
  defaultValues: extraDefaults,
}: ProductCreateFormProps) => {
  const { t } = useTranslation();
  const { handleSuccess } = useRouteModal();
  const form = useForm<ProductCreateSchemaType>({
    defaultValues: {
      ...getProductCreateFormDefaults(),
      ...extraDefaults,
    },
    // The fields hold already parsed values (the grid writes numbers and "").
    resolver: zodResolver(
      z.preprocess(
        (values: ProductCreateSchemaType) => values,
        schema ?? ProductCreateSchema,
      ),
    ),
  });

  const { mutateAsync, isPending } = useCreateProduct();

  const canViewRegions = useCan("regions");
  const {
    regions,
    isPending: isRegionsQueryPending,
    isError: isRegionsError,
    error: regionsError,
  } = useRegions({ limit: 9999 }, { enabled: canViewRegions });
  const isRegionsPending = canViewRegions && isRegionsQueryPending;

  if (isRegionsError && !isForbidden(regionsError)) {
    throw regionsError;
  }

  const regionsCurrencyMap = useMemo(() => {
    if (!regions?.length) {
      return {};
    }

    return regions.reduce<Record<string, string>>(
      (acc, reg) => {
        acc[reg.id] = reg.currency_code;
        return acc;
      },
      {},
    );
  }, [regions]);

  useEffect(() => subscribeVariantsToAttributes(form), [form]);

  const handleSubmit = form.handleSubmit(async (values, e) => {
    if (isRegionsPending) {
      return;
    }

    let isDraftSubmission = false;
    if (e?.nativeEvent instanceof SubmitEvent) {
      const submitter = e.nativeEvent.submitter;
      isDraftSubmission =
        submitter instanceof HTMLElement &&
        submitter.dataset.name === SAVE_DRAFT_BUTTON;
    }

    const media = values.media || [];
    const payload = { ...values, media: undefined };

    let uploadedMedia: UploadedMedia[] = [];
    try {
      if (media.length) {
        const thumbnailFile = media.find((m) => m.isThumbnail)?.file;
        const otherFiles = media
          .filter((m) => !m.isThumbnail)
          .flatMap((m) => (m.file ? [m.file] : []));

        const fileReqs: Promise<UploadedMedia[]>[] = [];
        if (thumbnailFile) {
          fileReqs.push(
            sdk.admin.uploads
              .mutate({ files: [thumbnailFile] })
              .then((r) => toUploadedMedia(r.files, true)),
          );
        }
        if (otherFiles.length) {
          fileReqs.push(
            sdk.admin.uploads
              .mutate({ files: otherFiles })
              .then((r) => toUploadedMedia(r.files, false)),
          );
        }

        uploadedMedia = (await Promise.all(fileReqs)).flat();
      }
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    }

    try {
      const data = await mutateAsync(
        normalizeProductFormValues({
          ...payload,
          media: uploadedMedia,
          status: isDraftSubmission ? "draft" : "published",
          regionsCurrencyMap,
        }),
      );

      toast.success(
        t("products.create.successToast", {
          title: data.product.title,
        }),
      );

      handleSuccess(`../${data.product.id}`);
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    }
  }, (errors) => showFormErrors(errors, form.getValues(), t));

  const defaultTabs = useMemo(
    () => [
      <ProductCreateDetailsForm key="details" />,
      <ProductCreateOrganizeForm key="organize" />,
      <ProductCreateAttributesForm key="attributes" />,
      <ProductCreateVariantsForm key="variants" />,
    ],
    [],
  );

  const hasCustomChildren = Children.count(children) > 0;

  return (
    <TabbedForm
      model="product"
      zone="create"
      form={form}
      onSubmit={handleSubmit}
      isLoading={isPending || isRegionsPending}
      footer={renderFooter}
    >
      {hasCustomChildren ? children : defaultTabs}
    </TabbedForm>
  );
};
