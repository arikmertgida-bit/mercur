import type { InferClientInput } from "@mercurjs/client"
import type { sdk } from "../../../lib/client"
import { useQueryParams } from "../../use-query-params"

type FulfillmentProviderListQuery = InferClientInput<
  typeof sdk.vendor.fulfillmentProviders.query
>

type UseFulfillmentProviderTableQueryProps = {
  prefix?: string
  pageSize?: number
}

export const useFulfillmentProvidersTableQuery = ({
  prefix,
  pageSize = 20,
}: UseFulfillmentProviderTableQueryProps) => {
  const queryObject = useQueryParams(
    ["offset", "q", "stock_location_id"],
    prefix
  )

  const { offset, q, stock_location_id } = queryObject

  const searchParams: FulfillmentProviderListQuery = {
    limit: pageSize,
    offset: offset ? Number(offset) : 0,
    stock_location_id,
    q,
  }

  return {
    searchParams,
    raw: queryObject,
  }
}
