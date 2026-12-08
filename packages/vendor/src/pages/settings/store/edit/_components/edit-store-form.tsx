import i18n from "i18next";
import {
  Button,
  Heading,
  Hint,
  Input,
  Select,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui";
import { useFieldArray, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import * as zod from "zod";
import { useCallback, useEffect, useRef } from "react";

import {
  FormExtensionZone,
  isValidHandleFormat,
  toHandle,
  useExtendableForm,
} from "@mercurjs/dashboard-shared";

import { FileType, FileUpload } from "@components/common/file-upload";
import { Form } from "@components/common/form";
import { HandleInput } from "@components/inputs/handle-input";
import { RouteDrawer, useRouteModal } from "@components/modals";
import { KeyboundForm } from "@components/utilities/keybound-form";
import { useDocumentDirection } from "@hooks/use-document-direction";
import { sdk } from "@lib/client";
import { getLocalizedCurrencyName } from "@lib/format-currency-name";
import { MediaSchema } from "@pages/products/create/constants";
import { HttpTypes } from "@mercurjs/types";
import { useUpdateSeller } from "@hooks/api";
import { languages } from "../../../../../i18n/languages";

type EditStoreFormProps = HttpTypes.StoreSellerResponse;

const EditStoreSchema = zod.object({
  name: zod
    .string()
    .min(1, { error: () => i18n.t("store.validation.nameRequired") }),
  handle: zod
    .string()
    .optional()
    .or(zod.literal(""))
    .refine((value) => !value || isValidHandleFormat(value), {
      error: () => i18n.t("fields.handleInvalidFormat"),
    }),
  email: zod
    .string()
    .min(1, { error: () => i18n.t("store.validation.emailRequired") })
    .email({ error: () => i18n.t("store.validation.emailInvalid") }),
  phone: zod.string().optional().or(zod.literal("")),
  description: zod.string().optional().or(zod.literal("")),
  website_url: zod.string().optional().or(zod.literal("")),
  notificationLocale: zod.string().min(1),
  media: zod.array(MediaSchema).optional(),
  bannerMedia: zod.array(MediaSchema).optional(),
});

const SUPPORTED_FORMATS = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/svg+xml",
];

const SUPPORTED_FORMATS_FILE_EXTENSIONS = [
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".heic",
  ".svg",
];

// Matches the same minimum-size rule enforced on the storefront side
// (`/sellers/[handle]`) — the logo renders up to ~96px in a circular area
// (with headroom for retina), the banner renders full-width with fill+cover.
const LOGO_MIN_DIMENSIONS = { width: 300, height: 300 };
const BANNER_MIN_DIMENSIONS = { width: 1200, height: 300 };

const getImageDimensions = (
  file: File,
): Promise<{ width: number; height: number }> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image could not be read."));
    };
    img.src = url;
  });

const stripWebsiteProtocol = (url: string | null | undefined): string =>
  url ? url.replace(/^https?:\/\//i, "") : "";

const getFileNameFromUrl = (
  url: string | null | undefined,
): string | undefined => {
  if (!url || url.startsWith("blob:")) return undefined;
  try {
    const pathname = new URL(url).pathname;
    const last = pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : undefined;
  } catch {
    const last = url.split("?")[0].split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last) : undefined;
  }
};

const ensureWebsiteProtocol = (url: string): string | null => {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

const getStoredLocale = (
  metadata: EditStoreFormProps["seller"]["metadata"],
): string | undefined =>
  typeof metadata?.locale === "string" ? metadata.locale : undefined;

const sortedLanguages = [...languages].sort((a, b) =>
  a.display_name.localeCompare(b.display_name),
);

export const EditStoreForm = ({ seller }: EditStoreFormProps) => {
  const { t, i18n } = useTranslation();
  const direction = useDocumentDirection();
  const { handleSuccess } = useRouteModal();

  const form = useExtendableForm({
    schema: EditStoreSchema,
    model: "seller",
    zone: "edit",
    data: seller,
    defaultValues: {
      name: seller.name ?? "",
      handle: seller.handle ?? "",
      email: seller.email ?? "",
      phone: seller.phone ?? "",
      description: seller.description ?? "",
      website_url: stripWebsiteProtocol(seller.website_url),
      notificationLocale: getStoredLocale(seller.metadata) ?? i18n.language,
      media: seller.logo
        ? [
            {
              id: "existing-logo",
              url: seller.logo,
              isThumbnail: false,
              file: null,
            },
          ]
        : [],
      bannerMedia: seller.banner
        ? [
            {
              id: "existing-banner",
              url: seller.banner,
              isThumbnail: false,
              file: null,
            },
          ]
        : [],
    },
  });

  const nameValue = useWatch({ control: form.control, name: "name" });
  const isInitialNameRender = useRef(true);

  useEffect(() => {
    if (isInitialNameRender.current) {
      isInitialNameRender.current = false;
      return;
    }

    form.setValue("handle", toHandle(nameValue ?? ""), {
      shouldValidate: true,
      shouldDirty: false,
    });
  }, [nameValue, form]);

  const { fields: logoFields } = useFieldArray({
    name: "media",
    control: form.control,
    keyName: "field_id",
  });

  const { fields: bannerFields } = useFieldArray({
    name: "bannerMedia",
    control: form.control,
    keyName: "field_id",
  });

  const { mutate, isPending } = useUpdateSeller(seller.id);

  const handleSubmit = form.handleSubmit(async (values) => {
    let logoUrl: string | null = null;
    let bannerUrl: string | null = null;

    const newLogoFile = values.media?.find((m) => m.file)?.file;
    const newBannerFile = values.bannerMedia?.find((m) => m.file)?.file;

    try {
      if (newLogoFile) {
        const uploaded = await sdk.vendor.uploads.mutate({
          files: [newLogoFile],
        });
        logoUrl = uploaded.files?.[0]?.url || null;
      } else if (values.media?.length) {
        logoUrl = values.media[0].url;
      }

      if (newBannerFile) {
        const uploaded = await sdk.vendor.uploads.mutate({
          files: [newBannerFile],
        });
        bannerUrl = uploaded.files?.[0]?.url || null;
      } else if (values.bannerMedia?.length) {
        bannerUrl = values.bannerMedia[0].url;
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("general.unknownError"),
      );
      return;
    }

    mutate(
      {
        name: values.name,
        handle: values.handle || undefined,
        email: values.email || undefined,
        phone: values.phone || null,
        description: values.description || null,
        website_url: ensureWebsiteProtocol(values.website_url ?? ""),
        logo: logoUrl,
        banner: bannerUrl,
        metadata: { ...(seller.metadata ?? {}), locale: values.notificationLocale },
        additional_data: values.additional_data,
      },
      {
        onSuccess: () => {
          toast.success(t("store.toast.update"));
          handleSuccess();
        },
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  });

  const hasInvalidFiles = useCallback(
    (fileList: FileType[], fieldName: "media" | "bannerMedia") => {
      const invalidFile = fileList.find(
        (f) => !SUPPORTED_FORMATS.includes(f.file.type),
      );

      if (invalidFile) {
        form.setError(fieldName, {
          type: "invalid_file",
          message: t("products.media.invalidFileType", {
            name: invalidFile.file.name,
            types: SUPPORTED_FORMATS_FILE_EXTENSIONS.join(", "),
          }),
        });

        return true;
      }

      return false;
    },
    [form, t],
  );

  const warnIfTooSmall = useCallback(
    async (
      file: File,
      min: typeof LOGO_MIN_DIMENSIONS,
      toastKey: "store.edit.logoTooSmall" | "store.edit.bannerTooSmall",
    ) => {
      try {
        const { width, height } = await getImageDimensions(file);
        if (width < min.width || height < min.height) {
          toast.warning(
            t(toastKey, {
              width,
              height,
              minWidth: min.width,
              minHeight: min.height,
            }),
          );
        }
      } catch {
        // If the dimensions can't be read, continue the upload without a warning
      }
    },
    [t],
  );

  const onLogoUploaded = (files: FileType[]) => {
    form.clearErrors("media");
    if (hasInvalidFiles(files, "media")) {
      return;
    }

    form.setValue("media", [{ ...files[0], isThumbnail: false }]);
    void warnIfTooSmall(files[0].file, LOGO_MIN_DIMENSIONS, "store.edit.logoTooSmall");
  };

  const onBannerUploaded = (files: FileType[]) => {
    form.clearErrors("bannerMedia");
    if (hasInvalidFiles(files, "bannerMedia")) {
      return;
    }

    form.setValue("bannerMedia", [{ ...files[0], isThumbnail: false }]);
    void warnIfTooSmall(files[0].file, BANNER_MIN_DIMENSIONS, "store.edit.bannerTooSmall");
  };

  const currencyCode = seller.currency_code?.toUpperCase() ?? "";
  const currencyName = currencyCode
    ? getLocalizedCurrencyName(currencyCode, i18n.language)
    : currencyCode;

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex flex-col gap-y-8 overflow-y-auto">
          <div className="flex flex-col gap-y-4">
            <Form.Field
              control={form.control}
              name="name"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>{t("fields.name")}</Form.Label>
                  <Form.Control>
                    <Input {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="description"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional>{t("fields.description")}</Form.Label>
                  <Form.Control>
                    <Textarea {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="handle"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label tooltip={t("store.handleTooltip")}>
                    {t("fields.handle")}
                  </Form.Label>
                  <Form.Control>
                    <HandleInput {...field} disabled />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="email"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>{t("fields.email")}</Form.Label>
                  <Form.Control>
                    <Input type="email" {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="phone"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional>{t("fields.phone")}</Form.Label>
                  <Form.Control>
                    <Input type="tel" {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="website_url"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label optional>{t("fields.website")}</Form.Label>
                  <Form.Control>
                    <HandleInput prefix="https://" {...field} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="notificationLocale"
              render={({ field: { ref, ...field } }) => (
                <Form.Item>
                  <Form.Label tooltip={t("store.edit.notificationLanguageHint")}>
                    {t("store.edit.notificationLanguageLabel")}
                  </Form.Label>
                  <Form.Control>
                    <Select dir={direction} {...field} onValueChange={field.onChange}>
                      <Select.Trigger
                        ref={ref}
                        data-testid="store-edit-notification-locale-select"
                      >
                        <Select.Value
                          placeholder={t("store.edit.notificationLanguagePlaceholder")}
                        >
                          {
                            sortedLanguages.find(
                              (language) => language.code === field.value,
                            )?.display_name
                          }
                        </Select.Value>
                      </Select.Trigger>
                      <Select.Content>
                        {sortedLanguages.map((language) => (
                          <Select.Item
                            key={language.code}
                            value={language.code}
                            data-testid={`store-edit-notification-locale-option-${language.code}`}
                          >
                            {language.display_name}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select>
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
            <Form.Item>
              <Form.Label>{t("fields.currency")}</Form.Label>
              <Select value={currencyCode} disabled>
                <Select.Trigger>
                  <Select.Value placeholder={currencyName}>
                    {currencyName}
                  </Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value={currencyCode}>{currencyName}</Select.Item>
                </Select.Content>
              </Select>
            </Form.Item>
          </div>
          <div className="border-ui-border-base border-t" />
          <div className="flex flex-col gap-y-4">
            <Heading level="h2">{t("store.edit.mediaHeading")}</Heading>
            <Form.Field
              name="media"
              control={form.control}
              render={() => {
                const logoFile = logoFields[0];
                const previewUrl = logoFile?.url || null;

                return (
                  <Form.Item>
                    <div className="flex items-center gap-x-1">
                      <Form.Label>{t("store.logo")}</Form.Label>
                      <Text
                        size="small"
                        leading="compact"
                        className="text-ui-fg-muted"
                      >
                        {t("store.edit.logoRecommendedSize")}
                      </Text>
                    </div>
                    <Form.Control>
                      <FileUpload
                        uploadedImage={previewUrl}
                        fileName={
                          logoFile?.file?.name ??
                          getFileNameFromUrl(logoFile?.url)
                        }
                        fileSize={logoFile?.file?.size}
                        multiple={false}
                        label={t("store.edit.uploadLogoLabel")}
                        hint={t("store.edit.uploadLogoHint")}
                        hasError={!!form.formState.errors.media}
                        formats={SUPPORTED_FORMATS}
                        onUploaded={onLogoUploaded}
                        onRemove={() => form.setValue("media", [])}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                );
              }}
            />
            <Form.Field
              name="bannerMedia"
              control={form.control}
              render={() => {
                const bannerFile = bannerFields[0];
                const previewUrl = bannerFile?.url || null;

                return (
                  <Form.Item>
                    <div className="flex items-center gap-x-1">
                      <Form.Label>{t("store.banner")}</Form.Label>
                      <Text
                        size="small"
                        leading="compact"
                        className="text-ui-fg-muted"
                      >
                        {t("store.edit.bannerRecommendedSize")}
                      </Text>
                    </div>
                    <Form.Control>
                      <FileUpload
                        uploadedImage={previewUrl}
                        fileName={
                          bannerFile?.file?.name ??
                          getFileNameFromUrl(bannerFile?.url)
                        }
                        fileSize={bannerFile?.file?.size}
                        multiple={false}
                        label={t("store.edit.uploadBannerLabel")}
                        hint={t("store.edit.uploadBannerHint")}
                        hasError={!!form.formState.errors.bannerMedia}
                        formats={SUPPORTED_FORMATS}
                        onUploaded={onBannerUploaded}
                        onRemove={() => form.setValue("bannerMedia", [])}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                );
              }}
            />
            <Hint>{t("store.edit.mediaTipBody")}</Hint>
          </div>
          <FormExtensionZone
            model="seller"
            zone="edit"
            data={seller}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button
              size="small"
              type="submit"
              isLoading={isPending || form.formState.isSubmitting}
            >
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  );
};
