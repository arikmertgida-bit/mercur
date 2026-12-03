import { ClientError, InferClientInput, InferClientOutput } from "@mercurjs/client";
import {
  HttpTypes,
  ProductAttributeBatchInput,
} from "@mercurjs/types";
import {
  QueryKey,
  useMutation,
  UseMutationOptions,
  useQuery,
  UseQueryOptions,
} from "@tanstack/react-query";
import { sdk } from "../../lib/client";
import { queryClient } from "../../lib/query-client";
import { queryKeysFactory } from "../../lib/query-key-factory";
import { inventoryItemsQueryKeys } from "./inventory.tsx";

const PRODUCTS_QUERY_KEY = "products" as const;
export const productsQueryKeys = queryKeysFactory(PRODUCTS_QUERY_KEY);

const VARIANTS_QUERY_KEY = "product_variants" as const;
export const variantsQueryKeys = queryKeysFactory(VARIANTS_QUERY_KEY);

const PRODUCT_CHANGE_QUERY_KEY = "product_change" as const;
export const productChangeQueryKeys = queryKeysFactory(
  PRODUCT_CHANGE_QUERY_KEY,
);

type ProductChangeResponse = InferClientOutput<
  typeof sdk.admin.products.$id.preview.query
>;

// --- Product queries ---

export const useProduct = (
  id: string,
  query?: Omit<InferClientInput<typeof sdk.admin.products.$id.query>, "$id">,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductResponse,
      ClientError,
      HttpTypes.AdminProductResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.admin.products.$id.query({ $id: id, ...query }),
    queryKey: productsQueryKeys.detail(id, query),
    ...options,
  });

  return { ...data, ...rest };
};

export type AdminProductListItem = HttpTypes.AdminProductListResponse["products"][number];

export const useProducts = (
  query?: InferClientInput<typeof sdk.admin.products.query>,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductListResponse,
      ClientError,
      HttpTypes.AdminProductListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.admin.products.query({ ...query }),
    queryKey: productsQueryKeys.list(query),
    ...options,
  });

  return { ...data, ...rest };
};

// --- Product mutations ---

export const useCreateProduct = (
  options?: UseMutationOptions<
    HttpTypes.AdminProductResponse,
    ClientError,
    InferClientInput<typeof sdk.admin.products.mutate>
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) => sdk.admin.products.mutate(payload),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      });
      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useUpdateProduct = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductResponse,
    ClientError,
    Omit<InferClientInput<typeof sdk.admin.products.$id.mutate>, "$id">
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.mutate({ $id: id, ...payload }),
    onSuccess: async (data, variables, context) => {
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      });
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(id),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useChangeProductSeller = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.$id.seller.mutate>,
    ClientError,
    Omit<InferClientInput<typeof sdk.admin.products.$id.seller.mutate>, "$id">
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.seller.mutate({ $id: id, ...payload }),
    onSuccess: async (data, variables, context) => {
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      });
      await queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(id),
      });
      await queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.all,
      });
      await queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.all,
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useDeleteProduct = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductDeleteResponse,
    ClientError,
    void
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: () => sdk.admin.products.$id.delete({ $id: id }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(id) });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useBatchProducts = (
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.batch.mutate>,
    ClientError,
    InferClientInput<typeof sdk.admin.products.batch.mutate>
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) => sdk.admin.products.batch.mutate(payload),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.all });
      options?.onSuccess?.(data, variables, context);
    },
  });
};

// --- Product action mutations ---

export const useConfirmProduct = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductResponse,
    ClientError,
    { internal_note?: string } | void
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.confirm.mutate({
        $id: id,
        ...(payload ?? {}),
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(id) });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useRejectProduct = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductResponse,
    ClientError,
    { message?: string }
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.reject.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(id) });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useRequestProductChanges = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminProductResponse,
    ClientError,
    { message?: string }
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.requestChanges.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(id) });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useProductChange = (
  productId: string,
  options?: Omit<
    UseQueryOptions<ProductChangeResponse, ClientError, ProductChangeResponse>,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.admin.products.$id.preview.query({ $id: productId }),
    queryKey: productChangeQueryKeys.detail(productId),
    ...options,
  });

  return { ...data, ...rest };
};

export const useConfirmProductChange = (
  productChangeId: string,
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.productChanges.$id.confirm.mutate>,
    ClientError,
    { internal_note?: string } | void
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.productChanges.$id.confirm.mutate({
        $id: productChangeId,
        ...(payload ?? {}),
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: productChangeQueryKeys.detail(productId),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useCancelProductChange = (
  productChangeId: string,
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.productChanges.$id.cancel.mutate>,
    ClientError,
    { internal_note?: string } | void
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.productChanges.$id.cancel.mutate({
        $id: productChangeId,
        ...(payload ?? {}),
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: productChangeQueryKeys.detail(productId),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useProductVariant = (
  productId: string,
  variantId: string,
  query?: Omit<InferClientInput<typeof sdk.admin.products.$id.variants.$variantId.query>, "$id" | "$variantId">,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductVariantResponse,
      ClientError,
      HttpTypes.AdminProductVariantResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.admin.products.$id.variants.$variantId.query({
        $id: productId,
        $variantId: variantId,
        ...query,
      }),
    queryKey: variantsQueryKeys.detail(variantId, query),
    ...options,
  });

  return { ...data, ...rest };
};

export const useProductVariants = (
  productId: string,
  query?: Omit<InferClientInput<typeof sdk.admin.products.$id.variants.query>, "$id">,
  options?: Omit<
    UseQueryOptions<
      HttpTypes.AdminProductVariantListResponse,
      ClientError,
      HttpTypes.AdminProductVariantListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >,
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.admin.products.$id.variants.query({ $id: productId, ...query }),
    queryKey: variantsQueryKeys.list({ productId, ...query }),
    ...options,
  });

  return { ...data, ...rest };
};

export const useCreateProductVariant = (
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.$id.variants.mutate>,
    ClientError,
    Omit<InferClientInput<typeof sdk.admin.products.$id.variants.mutate>, "$id">
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.variants.mutate({ $id: productId, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });
      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useUpdateProductVariant = (
  productId: string,
  variantId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.$id.variants.$variantId.mutate>,
    ClientError,
    Omit<
      InferClientInput<typeof sdk.admin.products.$id.variants.$variantId.mutate>,
      "$id" | "$variantId"
    >
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.variants.$variantId.mutate({
        $id: productId,
        $variantId: variantId,
        ...payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variantId),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useDeleteVariant = (
  productId: string,
  variantId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.$id.variants.$variantId.delete>,
    ClientError,
    void
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.admin.products.$id.variants.$variantId.delete({
        $id: productId,
        $variantId: variantId,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variantId),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useDeleteVariantLazy = (
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<
      typeof sdk.admin.products.$id.variants.$variantId.delete
    >,
    ClientError,
    { variantId: string }
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: ({ variantId }) =>
      sdk.admin.products.$id.variants.$variantId.delete({
        $id: productId,
        $variantId: variantId,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.detail(variables.variantId),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

// --- Product attribute sub-resource (SPEC-014: the batch endpoint is the
//     single attribute-mutation surface; add/edit/delete all go through it) ---

const PRODUCT_ATTRIBUTES_QUERY_KEY = "product_product_attributes" as const;
export const scopedProductAttributesQueryKeys = queryKeysFactory(
  PRODUCT_ATTRIBUTES_QUERY_KEY,
);

type ProductAttributeBatchResponse = InferClientOutput<
  typeof sdk.admin.products.$id.attributes.batch.mutate
>;

/** The batch body minus `product_id` (sourced from the path). */
export type ProductAttributeBatchPayload = Omit<
  ProductAttributeBatchInput,
  "product_id"
>;

/**
 * SPEC-014 §G: applies `add` / `remove` / `update` against
 * `POST /admin/products/:id/attributes/batch` (order remove → add → update on
 * the server). Returns the refreshed `{ product }`.
 */
export const useBatchProductAttributes = (
  productId: string,
  options?: UseMutationOptions<
    ProductAttributeBatchResponse,
    ClientError,
    ProductAttributeBatchPayload
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.attributes.batch.mutate({
        $id: productId,
        ...payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: scopedProductAttributesQueryKeys.lists(),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });
      options?.onSuccess?.(data, variables, context);
    },
  });
};

/**
 * Convenience wrapper to detach a single attribute (batch `remove`).
 */
export const useRemoveAttributeFromProduct = (
  productId: string,
  attributeId: string,
  options?: UseMutationOptions<ProductAttributeBatchResponse, ClientError, void>,
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.admin.products.$id.attributes.batch.mutate({
        $id: productId,
        remove: [attributeId],
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: scopedProductAttributesQueryKeys.lists(),
      });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });
      options?.onSuccess?.(data, variables, context);
    },
  });
};

// --- Variant batch mutations ---

export const useUpdateProductVariantsBatch = (
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.products.$id.variants.batch.mutate>,
    ClientError,
    InferClientInput<typeof sdk.admin.products.$id.variants.batch.mutate>["update"]
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.variants.batch.mutate({
        $id: productId,
        update: payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.details() });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useProductVariantsInventoryItemsBatch = (
  productId: string,
  options?: UseMutationOptions<
    InferClientOutput<
      typeof sdk.admin.products.$id.variants.inventoryItems.batch.mutate
    >,
    ClientError,
    Omit<
      InferClientInput<
        typeof sdk.admin.products.$id.variants.inventoryItems.batch.mutate
      >,
      "$id"
    >
  >,
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.admin.products.$id.variants.inventoryItems.batch.mutate({
        $id: productId,
        ...payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.lists() });
      queryClient.invalidateQueries({ queryKey: variantsQueryKeys.details() });
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.detail(productId),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};
