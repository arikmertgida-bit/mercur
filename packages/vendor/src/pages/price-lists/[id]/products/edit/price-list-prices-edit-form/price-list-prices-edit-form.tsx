import { DataGrid } from "@/components/data-grid";
import { RouteFocusModal, useRouteModal } from "@/components/modals";
import { KeyboundForm } from "@/components/utilities/keybound-form";
import { useBatchPriceListPrices } from "@/hooks/api";
import { castNumber } from "@/lib/cast-number";
import { usePriceListGridColumns } from "@/pages/price-lists/common/hooks/use-price-list-grid-columns";
import {
  PriceListUpdateProductsSchema,
} from "@/pages/price-lists/common/schemas";
import { initPriceListPricesRecord, isProductRow } from "@/pages/price-lists/common/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { HttpTypes } from "@medusajs/types";
import type { HttpTypes as VendorHttpTypes } from "@mercurjs/types";
import { Button, toast } from "@medusajs/ui";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { openDiscountReferencePrompt } from "../../../../../../lib/discount-reference-bridge";

type PriceListPricesEditFormProps = {
  priceList: HttpTypes.AdminPriceList;
  products: VendorHttpTypes.VendorProduct[];
  regions: HttpTypes.AdminRegion[];
  currencies: string[];
  pricePreferences: HttpTypes.AdminPricePreference[];
};

const PricingProductPricesSchema = z.object({
  products: PriceListUpdateProductsSchema,
});

export const PriceListPricesEditForm = ({
  priceList,
  products,
  regions,
  currencies,
  pricePreferences,
}: PriceListPricesEditFormProps) => {
  const { t } = useTranslation();
  const { handleSuccess, setCloseOnEscape } = useRouteModal();

  // Snapshot of the values the form opened with, compared on submit.
  const [initialValue] = useState(() => initPriceListPricesRecord(priceList, products));

  const form = useForm<z.infer<typeof PricingProductPricesSchema>>({
    defaultValues: {
      products: initialValue,
    },
    resolver: zodResolver(PricingProductPricesSchema),
  });

  const { mutate, isPending } = useBatchPriceListPrices(priceList.id);

  const handleSubmit = form.handleSubmit((values) => {
    const { products } = values;

    const { pricesToDelete, pricesToCreate, pricesToUpdate } = sortPrices(
      products,
      initialValue,
      regions,
    );

    mutate(
      {
        delete: pricesToDelete,
        update: pricesToUpdate,
        create: pricesToCreate,
      },
      {
        onSuccess: () => {
          toast.success(t("priceLists.products.edit.successToast"));

          handleSuccess();
        },
        onError: (error) => {
          if (openDiscountReferencePrompt(error)) {
            return;
          }
          toast.error(error.message);
        },
      },
    );
  });

  const columns = usePriceListGridColumns({
    currencies,
    regions,
    pricePreferences,
  });

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex size-full flex-col">
        <RouteFocusModal.Header />
        <RouteFocusModal.Body className="flex flex-col overflow-hidden">
          <DataGrid
            columns={columns}
            data={products}
            getSubRows={(row) => {
              if (isProductRow(row) && row.variants) {
                return row.variants;
              }
            }}
            state={form}
            onEditingChange={(editing) => setCloseOnEscape(!editing)}
          />
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  );
};

type PriceObject = {
  variantId: string;
  currencyCode: string;
  regionId?: string;
  amount: number;
  id?: string | null;
};

function convertToPriceArray(
  data: PriceListUpdateProductsSchema,
  regions: HttpTypes.AdminRegion[],
) {
  const prices: PriceObject[] = [];

  const regionCurrencyMap = regions.reduce<Record<string, string>>(
    (map, region) => {
      map[region.id] = region.currency_code;
      return map;
    },
    {},
  );

  for (const [_productId, product] of Object.entries(data || {})) {
    const { variants } = product || {};

    for (const [variantId, variant] of Object.entries(variants || {})) {
      const { currency_prices: currencyPrices, region_prices: regionPrices } =
        variant || {};

      for (const [currencyCode, currencyPrice] of Object.entries(
        currencyPrices || {},
      )) {
        if (
          currencyPrice?.amount !== "" &&
          typeof currencyPrice?.amount !== "undefined"
        ) {
          prices.push({
            variantId,
            currencyCode,
            amount: castNumber(currencyPrice.amount),
            id: currencyPrice.id,
          });
        }
      }

      for (const [regionId, regionPrice] of Object.entries(
        regionPrices || {},
      )) {
        if (
          regionPrice?.amount !== "" &&
          typeof regionPrice?.amount !== "undefined"
        ) {
          prices.push({
            variantId,
            regionId,
            currencyCode: regionCurrencyMap[regionId],
            amount: castNumber(regionPrice.amount),
            id: regionPrice.id,
          });
        }
      }
    }
  }

  return prices;
}

function createMapKey(obj: PriceObject) {
  return `${obj.variantId}-${obj.currencyCode}-${obj.regionId || "none"}-${
    obj.id || "none"
  }`;
}

function comparePrices(initialPrices: PriceObject[], newPrices: PriceObject[]) {
  const pricesToUpdate: HttpTypes.AdminUpdatePriceListPrice[] = [];
  const pricesToCreate: HttpTypes.AdminCreatePriceListPrice[] = [];
  const pricesToDelete: string[] = [];

  const initialPriceMap = initialPrices.reduce<Record<string, (typeof initialPrices)[0]>>(
    (map, price) => {
      map[createMapKey(price)] = price;
      return map;
    },
    {},
  );

  const newPriceMap = newPrices.reduce<Record<string, (typeof newPrices)[0]>>(
    (map, price) => {
      map[createMapKey(price)] = price;
      return map;
    },
    {},
  );

  const keys = new Set([
    ...Object.keys(initialPriceMap),
    ...Object.keys(newPriceMap),
  ]);

  for (const key of keys) {
    const initialPrice = initialPriceMap[key];
    const newPrice = newPriceMap[key];

    if (initialPrice && newPrice) {
      if (isNaN(newPrice.amount) && newPrice.id) {
        pricesToDelete.push(newPrice.id);
      }

      if (initialPrice.amount !== newPrice.amount && newPrice.id) {
        pricesToUpdate.push({
          id: newPrice.id,
          variant_id: newPrice.variantId,
          currency_code: newPrice.currencyCode,
          rules: newPrice.regionId
            ? { region_id: newPrice.regionId }
            : undefined,
          amount: newPrice.amount,
        });
      }
    }

    if (!initialPrice && newPrice) {
      pricesToCreate.push({
        variant_id: newPrice.variantId,
        currency_code: newPrice.currencyCode,
        rules: newPrice.regionId ? { region_id: newPrice.regionId } : undefined,
        amount: newPrice.amount,
      });
    }

    if (initialPrice && !newPrice && initialPrice.id) {
      pricesToDelete.push(initialPrice.id);
    }
  }

  return { pricesToDelete, pricesToCreate, pricesToUpdate };
}

function sortPrices(
  data: PriceListUpdateProductsSchema,
  initialValue: PriceListUpdateProductsSchema,
  regions: HttpTypes.AdminRegion[],
) {
  const initialPrices = convertToPriceArray(initialValue, regions);
  const newPrices = convertToPriceArray(data, regions);

  return comparePrices(initialPrices, newPrices);
}
