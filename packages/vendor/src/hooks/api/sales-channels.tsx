import {
  ClientError,
  InferClientInput,
  InferClientOutput,
} from "@mercurjs/client";
import {
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import { sdk } from "../../lib/client";
import { queryClient } from "../../lib/query-client";
import { queryKeysFactory } from "../../lib/query-key-factory";
import { productsQueryKeys } from "./products";

const SALES_CHANNELS_QUERY_KEY = "sales-channels" as const;
export const salesChannelsQueryKeys = queryKeysFactory(
  SALES_CHANNELS_QUERY_KEY
);

export const useSalesChannel = (
  id: string,
  query?: Omit<
    InferClientInput<typeof sdk.vendor.salesChannels.$id.query>,
      "$id"
  >,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.salesChannels.$id.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.salesChannels.$id.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: salesChannelsQueryKeys.detail(id),
    queryFn: async () => sdk.vendor.salesChannels.$id.query({ $id: id, ...query }),
    ...options,
  });

  return { ...data, ...rest };
};

export const useSalesChannels = (
  query?: InferClientInput<typeof sdk.vendor.salesChannels.query>,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.salesChannels.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.salesChannels.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.vendor.salesChannels.query({ ...query }),
    queryKey: salesChannelsQueryKeys.list(query),
    ...options,
  });

  return { ...data, ...rest };
};

export const useSalesChannelRemoveProducts = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.salesChannels.$id.products.mutate>,
    ClientError,
    { remove: string[] }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.vendor.salesChannels.$id.products.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      });
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      });

      // Invalidate the products that were removed
      for (const product of variables?.remove || []) {
        queryClient.invalidateQueries({
          queryKey: productsQueryKeys.detail(product),
        });
      }

      // Invalidate the products list query
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};

export const useSalesChannelAddProducts = (
  id: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.vendor.salesChannels.$id.products.mutate>,
    ClientError,
    { add: string[] }
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) =>
      sdk.vendor.salesChannels.$id.products.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.lists(),
      });
      queryClient.invalidateQueries({
        queryKey: salesChannelsQueryKeys.detail(id),
      });

      // Invalidate the products that were added
      for (const product of variables?.add || []) {
        queryClient.invalidateQueries({
          queryKey: productsQueryKeys.detail(product),
        });
      }

      // Invalidate the products list query
      queryClient.invalidateQueries({
        queryKey: productsQueryKeys.lists(),
      });

      options?.onSuccess?.(data, variables, context);
    },
  });
};
