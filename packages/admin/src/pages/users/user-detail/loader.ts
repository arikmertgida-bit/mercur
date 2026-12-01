import { LoaderFunctionArgs } from "react-router-dom"

import { usersQueryKeys } from "../../../hooks/api/users"
import { sdk } from "../../../lib/client"
import { getRequiredParam } from "@lib/route-params"
import { queryClient } from "../../../lib/query-client"

const userDetailQuery = (id: string) => ({
  queryKey: usersQueryKeys.detail(id),
  queryFn: async () => sdk.admin.users.$id.query({ $id: id }),
})

export const userLoader = async ({ params }: LoaderFunctionArgs) => {
  const query = userDetailQuery(getRequiredParam(params, "id"))

  return queryClient.ensureQueryData(query)
}
