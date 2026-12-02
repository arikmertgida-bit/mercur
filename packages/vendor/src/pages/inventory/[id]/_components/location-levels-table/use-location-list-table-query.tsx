import { useQueryParams } from "@hooks/use-query-params"

export const useLocationLevelTableQuery = ({
  pageSize = 20,
  prefix,
}: {
  pageSize?: number
  prefix?: string
}) => {
  const raw = useQueryParams(["offset"], prefix)

  const searchParams = {
    limit: pageSize,
    offset: raw.offset ? Number(raw.offset) : 0,
  }

  return {
    searchParams,
    raw,
  }
}
