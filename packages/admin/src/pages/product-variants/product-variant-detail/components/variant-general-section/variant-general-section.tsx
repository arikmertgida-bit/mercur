import { PencilSquare, Trash } from "@medusajs/icons";
import { Badge, Container, Heading, toast, usePrompt } from "@medusajs/ui";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useRequiredParam } from "@mercurjs/dashboard-shared"
import { ProductVariantDTO } from "@mercurjs/types"
import { ActionMenu } from "../../../../../components/common/action-menu"
import { SectionRow } from "../../../../../components/common/section"
import { useDeleteVariant } from "../../../../../hooks/api/products"

export function VariantGeneralSection({
  variant,
}: {
  variant: ProductVariantDTO;
}) {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const navigate = useNavigate();

  // The section renders under `products/:id/variants/:variant_id`.
  const productId = useRequiredParam("id");
  const { mutate } = useDeleteVariant(productId, variant.id);

  const handleDelete = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("products.variant.deleteWarning", {
        title: variant.title,
      }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    });

    if (!res) {
      return;
    }

    mutate(undefined, {
      onSuccess: () => {
        navigate("..", { replace: true });
      },
      onError: (error) => {
        toast.error(error.message);
      },
    });
  };

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <div className="flex items-center gap-2">
            <Heading>{variant.title}</Heading>
          </div>
          <span className="text-ui-fg-subtle txt-small mt-2">
            {t("labels.productVariant")}
          </span>
        </div>
        <div className="flex items-center gap-x-4">
          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    label: t("actions.edit"),
                    to: "edit",
                    permission: "products:edit",
                    icon: <PencilSquare />,
                  },
                ],
              },
              {
                actions: [
                  {
                    label: t("actions.delete"),
                    onClick: handleDelete,
                    permission: "products:manage",
                    icon: <Trash />,
                  },
                ],
              },
            ]}
          />
        </div>
      </div>

      <SectionRow title={t("fields.sku")} value={variant.sku} />
      {(variant.options ?? []).map((opt) => {
        const title = opt.option?.title
        if (!title || !opt.value) return null
        return (
          <SectionRow
            key={opt.id}
            title={title}
            value={
              <div className="flex flex-wrap items-center gap-1">
                <Badge size="2xsmall">{opt.value}</Badge>
              </div>
            }
          />
        )
      })}
    </Container>
  );
}
