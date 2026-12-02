import {
  ClientError,
  InferClientInput,
  InferClientOutput,
} from "@mercurjs/client";
import {
  useQuery,
  UseQueryOptions,
} from "@tanstack/react-query";
import { sdk } from "../../lib/client";
import { queryKeysFactory } from "../../lib/query-key-factory";

const REFUND_REASONS_QUERY_KEY = "refund_reasons" as const;
export const refundReasonsQueryKeys = queryKeysFactory(
  REFUND_REASONS_QUERY_KEY
);

export const useRefundReasons = (
  query?: InferClientInput<typeof sdk.vendor.refundReasons.query>,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.refundReasons.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.refundReasons.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.vendor.refundReasons.query({ ...query }),
    queryKey: refundReasonsQueryKeys.list(query),
    ...options,
  });

  return { ...data, ...rest };
};

export const useRefundReason = (
  id: string,
  query?: Omit<
    InferClientInput<typeof sdk.vendor.refundReasons.$id.query>,
      "$id"
  >,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.vendor.refundReasons.$id.query>,
      ClientError,
      InferClientOutput<typeof sdk.vendor.refundReasons.$id.query>
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.vendor.refundReasons.$id.query({ $id: id, ...query }),
    queryKey: refundReasonsQueryKeys.detail(id),
    ...options,
  });

  return { ...data, ...rest };
};
