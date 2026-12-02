import {
  NumberComparisonFilterSchema,
  parseJsonQueryParam,
} from "@mercurjs/dashboard-shared"

import { useQueryParams } from "../../../../../hooks/use-query-params"

export const useReservationsTableQuery = ({
  pageSize = 20,
  prefix,
}: {
  pageSize?: number
  prefix?: string
}) => {
  const raw = useQueryParams(
    [
      "offset",
      "id",
      "location_id",
      "inventory_item_id",
      "quantity",
      "line_item_id",
      "description",
      "created_by",
    ],
    prefix
  )

  const { offset, quantity, ...params } = raw

  const searchParams = {
    limit: pageSize,
    offset: offset ? Number(offset) : 0,
    quantity: parseJsonQueryParam(quantity, NumberComparisonFilterSchema),
    ...params,
  }

  return {
    searchParams,
    raw,
  }
}
