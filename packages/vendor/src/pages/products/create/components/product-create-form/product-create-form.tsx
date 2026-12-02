import { ClientError, InferClientOutput } from "@mercurjs/client"
import { MercurFeatureFlags } from "@mercurjs/types/feature-flags"
import { HttpTypes } from "@medusajs/types"
import { Button, toast } from "@medusajs/ui"
import { TFunction } from "i18next"
import { ReactNode, useEffect, useMemo, Children } from "react"
import { useForm, DeepPartial, FieldErrors } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"

import { RouteFocusModal, useRouteModal } from "@components/modals"
import {
  type FooterRenderProps,
  TabbedForm,
} from "@components/tabbed-form/tabbed-form"
import {
  useCreateProduct,
  useFeatureFlags,
  useIsSellerActive,
  useRegions,
} from "@hooks/api"
import { sdk } from "@lib/client"
import { sellerSuspensionBridge } from "@lib/seller-suspension-bridge"

import { getProductCreateFormDefaults, ProductCreateSchema } from "../../constants"
import { ProductCreateSchemaType } from "../../types"
import {
  subscribeVariantsToAttributes,
  buildVariantMediaUpdates,
  normalizeProductFormValues,
  VariantMediaUpdate,
} from "../../utils"
import {
  ProductMediaUploadProvider,
  ResolvedMediaEntry,
  useProductMediaUpload,
} from "../../../common/hooks/use-product-media-upload"
import {
  collectFormErrors,
  FormErrorEntry,
  FormErrorList,
} from "../../../common/components/form-error-list"
import { ProductCreateAttributesForm } from "../product-create-attributes-form"
import { ProductCreateDetailsForm } from "../product-create-details-form"
import { ProductCreateOrganizeForm } from "../product-create-organize-form"
import { ProductCreateVariantsForm } from "../product-create-variants-form"

type ProductCreateFormProps = {
  children?: ReactNode
  schema?: typeof ProductCreateSchema
  defaultValues?: DeepPartial<ProductCreateSchemaType>
}

type UploadedMediaEntry = ResolvedMediaEntry

const FIELD_LABEL_KEYS: Record<string, string> = {
  title: "products.fields.title.label",
  subtitle: "products.fields.subtitle.label",
  handle: "products.fields.handle.label",
  description: "products.fields.description.label",
  media: "products.media.label",
  type_id: "products.fields.type.label",
  collection_id: "products.fields.collection.label",
  category_id: "fields.category",
  tags: "products.fields.tags.label",
  origin_country: "products.fields.countryOrigin.label",
  shipping_profile_id: "products.fields.shipping_profile.label",
  attributes: "products.create.tabs.attributes",
  variants: "products.fields.variants.label",
}

/**
 * Names the field an error belongs to the way the seller sees it: the
 * attribute or variant title for rows, the field label otherwise.
 */
const getErrorLabel = (
  { path }: FormErrorEntry,
  values: ProductCreateSchemaType,
  t: TFunction
): string => {
  const [field = "", index] = path
  const position = Number(index)

  if (field === "attributes" && Number.isInteger(position)) {
    const title = values.attributes?.[position]?.title
    if (title) return title
  }

  if (field === "variants" && Number.isInteger(position)) {
    const title = values.variants[position]?.title
    if (title) return title
  }

  const key = FIELD_LABEL_KEYS[field]
  return key ? t(key) : field
}

const showFormErrors = (
  errors: FieldErrors<ProductCreateSchemaType>,
  values: ProductCreateSchemaType,
  t: TFunction
): void => {
  const lines = collectFormErrors(errors).map((entry) => ({
    id: entry.path.join("."),
    label: getErrorLabel(entry, values, t),
    message: entry.message,
  }))

  toast.error(t("products.create.errors.formIncomplete"), {
    description: (
      <FormErrorList
        lines={lines}
        moreLabel={(count) => t("general.plusCountMore", { count })}
      />
    ),
  })
}

/**
 * Fires the per-variant `thumbnail`/`images.add` follow-up calls (see
 * `VendorUpdateProductVariant` — `packages/core/src/api/vendor/products/validators.ts`)
 * once the product and its real variant/image ids exist. Runs after the
 * product is already created and the seller already navigated away, so a
 * failed variant here never blocks or reverts the product itself — it only
 * surfaces as a toast naming the affected variants.
 */
const applyVariantMediaUpdates = async (
  productId: string,
  updates: VariantMediaUpdate[],
  t: TFunction
): Promise<void> => {
  if (updates.length === 0) {
    return
  }

  // Sequential, not Promise.allSettled: every variant update for the same
  // product goes through productEditUpdateVariantsWorkflow, which stages a
  // `product_change` record and hard-rejects
  // ("There is already an active update request for this product") while
  // one is already pending for that product_id
  // (validateNoPendingProductChangeStep). Firing these concurrently means
  // only whichever request's staging step wins the race succeeds — every
  // other one observes the not-yet-cleared pending change and fails, which
  // is exactly the "some variants never got their image" symptom this was
  // producing on multi-variant products.
  const failedVariantTitles = await updates.reduce<Promise<string[]>>(
    (previous, update) =>
      previous.then(async (failed) => {
        try {
          await sdk.vendor.products.$id.variants.$variantId.mutate({
            $id: productId,
            $variantId: update.variantId,
            thumbnail: update.thumbnail,
            images: update.imageIds.length
              ? { add: update.imageIds }
              : undefined,
          })
          return failed
        } catch {
          return [...failed, update.variantTitle]
        }
      }),
    Promise.resolve([])
  )

  if (failedVariantTitles.length > 0) {
    toast.warning(
      t("products.create.variants.mediaPicker.partialFailureToast", {
        variants: failedVariantTitles.join(", "),
      })
    )
  }
}

const ProductCreateFooter = ({
  isLastTab,
  onNext,
  isLoading,
  onSaveAsDraft,
}: FooterRenderProps & { onSaveAsDraft: () => void }) => {
  const { t } = useTranslation()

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
        variant="secondary"
        size="small"
        type="button"
        onClick={onSaveAsDraft}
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
  )
}

// Uploads happen in the background the moment a seller picks an image (see
// `ProductMediaUploadProvider`), so the provider has to sit above the whole
// tabbed form — the media tab registers uploads into it, and this
// component's own submit handler reads the finished results back out of it.
export const ProductCreateForm = (props: ProductCreateFormProps) => {
  return (
    <ProductMediaUploadProvider>
      <ProductCreateFormContent {...props} />
    </ProductMediaUploadProvider>
  )
}

const ProductCreateFormContent = ({
  children,
  schema,
  defaultValues: extraDefaults,
}: ProductCreateFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { isUploading: isMediaUploading, resolveMedia } = useProductMediaUpload()
  const form = useForm<ProductCreateSchemaType>({
    defaultValues: {
      ...getProductCreateFormDefaults(),
      ...extraDefaults,
    },
    // The fields hold already parsed values (the grid writes numbers and "").
    resolver: zodResolver(
      z.preprocess(
        (values: ProductCreateSchemaType) => values,
        schema ?? ProductCreateSchema
      )
    ),
  })

  const { mutateAsync, isPending } = useCreateProduct()

  // Every region's currency, not just the seller's own onboarding currency —
  // mirrors `@mercurjs/admin`'s product-create-form (`regionsCurrencyMap`) so
  // a seller's variant prices cover every currency the marketplace sells in.
  const { regions } = useRegions({ limit: 9999 })
  const currencies = useMemo(() => {
    return Array.from(
      new Set((regions ?? []).map((region) => region.currency_code))
    )
  }, [regions])

  const { feature_flags } = useFeatureFlags()
  const productRequestEnabled =
    !!feature_flags?.[MercurFeatureFlags.PRODUCT_REQUEST]
  const isSellerActive = useIsSellerActive()

  useEffect(() => subscribeVariantsToAttributes(form), [form])

  const submitProduct = async (
    values: ProductCreateSchemaType,
    isDraftSubmission: boolean
  ) => {
    if (!isSellerActive) {
      sellerSuspensionBridge.requestOpen()
      return
    }

    const media = values.media || []
    const payload = { ...values, media: undefined }

    // Every file was already uploaded in the background as soon as it was
    // picked (see `ProductMediaUploadProvider`) — this just reads back the
    // finished results. `null` means something is still uploading or failed,
    // which the Publish/Save-as-draft buttons already guard against via
    // `isMediaUploading`, but re-checking here closes the race where a
    // request fails in the instant between the button re-enabling and the
    // click landing.
    const uploadedMedia: UploadedMediaEntry[] | null = resolveMedia(media)
    if (uploadedMedia === null) {
      toast.error(t("products.create.errors.mediaUploadFailed"))
      return
    }

    const submittedStatus: HttpTypes.AdminProductStatus = isDraftSubmission
      ? "draft"
      : productRequestEnabled
        ? "proposed"
        : "published"

    await mutateAsync(
      normalizeProductFormValues(
        {
          ...payload,
          media: uploadedMedia,
          status: submittedStatus,
        },
        currencies,
      ),
      {
        onSuccess: (data: InferClientOutput<typeof sdk.vendor.products.mutate>) => {
          if (submittedStatus === "proposed") {
            toast.success(t("products.create.requestSuccessToast"))
          } else {
            toast.success(
              t("products.create.successToast", {
                title: data.product.title,
              })
            )
          }

          handleSuccess(`../${data.product.id}`)

          // Image selections are applied through a separate endpoint that can
          // only establish the product-image relation once the product
          // actually exists (see plan) — even if this fails, the product was
          // already created, so it runs in the background without blocking
          // the navigation/toast.
          try {
            const clientMediaIdToUrl = new Map(
              uploadedMedia
                .filter(
                  (m): m is UploadedMediaEntry & { clientMediaId: string } =>
                    !!m.clientMediaId
                )
                .map((m) => [m.clientMediaId, m.url])
            )
            const urlToImageId = new Map(
              (data.product.images ?? []).map((image) => [
                image.url,
                image.id,
              ])
            )
            const skuToVariantId = new Map(
              (data.product.variants ?? [])
                .flatMap((v): [string, string][] =>
                  v.sku ? [[v.sku, v.id]] : []
                )
            )

            const variantMediaUpdates = buildVariantMediaUpdates(
              values.variants,
              clientMediaIdToUrl,
              urlToImageId,
              skuToVariantId
            )

            void applyVariantMediaUpdates(data.product.id, variantMediaUpdates, t)
          } catch (error) {
            if (error instanceof Error) {
              toast.error(error.message)
            }
          }
        },
        onError: (error: ClientError) => {
          toast.error(error.message)
        },
      }
    )
  }

  const handleSubmit = form.handleSubmit(
    async (values) => {
      await submitProduct(values, false)
    },
    (errors) => {
      // The DataGrid marks the affected cells and TabbedForm opens the tab
      // holding the first error; the toast names every field so nothing on
      // another tab goes unnoticed.
      showFormErrors(errors, form.getValues(), t)
    }
  )

  const handleSaveAsDraft = async () => {
    // Drafts only require a title and the shipping profile every product must
    // have; bypass the full schema so users can save incomplete products
    // without filling category, attributes, etc.
    const isDraftValid = await form.trigger(["title", "shipping_profile_id"])
    if (!isDraftValid) {
      showFormErrors(
        {
          title: form.getFieldState("title").error,
          shipping_profile_id: form.getFieldState("shipping_profile_id").error,
        },
        form.getValues(),
        t
      )
      return
    }
    await submitProduct(form.getValues(), true)
  }

  const defaultTabs = useMemo(
    () => [
      <ProductCreateDetailsForm key="details" />,
      <ProductCreateOrganizeForm key="organize" />,
      <ProductCreateAttributesForm key="attributes" />,
      <ProductCreateVariantsForm key="variants" />,
    ],
    []
  )

  const renderFooter = (footerProps: FooterRenderProps): ReactNode => (
    <ProductCreateFooter {...footerProps} onSaveAsDraft={handleSaveAsDraft} />
  )

  const hasCustomChildren = Children.count(children) > 0

  return (
    <TabbedForm
      model="product"
      zone="create"
      form={form}
      onSubmit={handleSubmit}
      isLoading={isPending || isMediaUploading}
      footer={renderFooter}
    >
      {hasCustomChildren ? children : defaultTabs}
    </TabbedForm>
  )
}
