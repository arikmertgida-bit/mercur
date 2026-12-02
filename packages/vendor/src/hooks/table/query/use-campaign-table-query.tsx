import {
  DateComparisonFilterSchema,
  parseJsonQueryParam,
} from "@mercurjs/dashboard-shared"
import { z } from "zod"
import { useQueryParams } from "../../use-query-params"

// The select filters come from the URL, so unknown values are dropped.
const CampaignStatusSchema = z.enum(["active", "scheduled", "expired"])
const CampaignBudgetTypeSchema = z.enum(["spend", "usage"])

type UseCampaignTableQueryProps = {
  prefix?: string
  pageSize?: number
}

export const useCampaignTableQuery = ({
  prefix,
  pageSize = 20,
}: UseCampaignTableQueryProps) => {
  const queryObject = useQueryParams(
    ["offset", "q", "order", "created_at", "updated_at", "budget_type", "status"],
    prefix
  )

  const { offset, q, order, created_at, updated_at, budget_type, status } =
    queryObject
  const searchParams = {
    limit: pageSize,
    offset: offset ? Number(offset) : 0,
    order: order ?? "-created_at",
    created_at: parseJsonQueryParam(created_at, DateComparisonFilterSchema),
    updated_at: parseJsonQueryParam(updated_at, DateComparisonFilterSchema),
    budget_type: CampaignBudgetTypeSchema.safeParse(budget_type).data,
    status: CampaignStatusSchema.safeParse(status).data,
    q,
  }

  return {
    searchParams,
    raw: queryObject,
  }
}
