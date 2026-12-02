import {
  ClientError,
  InferClientInput,
  InferClientOutput,
} from "@mercurjs/client";
import {
  UseQueryOptions,
  useQuery,
} from "@tanstack/react-query";
import { sdk } from "../../lib/client";
import { queryKeysFactory } from "../../lib/query-key-factory";

const REGIONS_QUERY_KEY = "regions" as const;
export const regionsQueryKeys = queryKeysFactory(REGIONS_QUERY_KEY);

export const useRegion = (
  id: string,
  query?: Omit<InferClientInput<typeof sdk.vendor.regions.$id.query>, "$id">,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.regions.$id.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.regions.$id.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: regionsQueryKeys.detail(id, query),
    queryFn: async () => sdk.vendor.regions.$id.query({ $id: id, ...query }),
    ...options,
  });

  return { ...data, ...rest };
};

export const useRegions = (
  query?: InferClientInput<typeof sdk.vendor.regions.query>,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.regions.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.regions.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.vendor.regions.query({ ...query }),
    queryKey: regionsQueryKeys.list(query),
    ...options,
  });

  return { ...data, ...rest };
};
