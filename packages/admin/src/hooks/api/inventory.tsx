import type {
  ClientError,
  InferClientInput,
  InferClientOutput,
} from "@mercurjs/client"
import type { HttpTypes } from "@medusajs/types"
import {
  type QueryKey,
  type UseMutationOptions,
  type UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"

import { sdk } from "@lib/client"
import { queryClient } from "@lib/query-client"
import { queryKeysFactory } from "@lib/query-key-factory"
import { variantsQueryKeys } from "./products"

type InventoryItemResponse = InferClientOutput<
  typeof sdk.admin.inventoryItems.$id.query
>

type InventoryItemLevelsResponse = InferClientOutput<
  typeof sdk.admin.inventoryItems.$id.locationLevels.query
>

const INVENTORY_ITEMS_QUERY_KEY = "inventory_items" as const
export const inventoryItemsQueryKeys = queryKeysFactory(
  INVENTORY_ITEMS_QUERY_KEY
)

const INVENTORY_ITEM_LEVELS_QUERY_KEY = "inventory_item_levels" as const
export const inventoryItemLevelsQueryKeys = queryKeysFactory(
  INVENTORY_ITEM_LEVELS_QUERY_KEY
)

export const useInventoryItems = (
  query?: InferClientInput<typeof sdk.admin.inventoryItems.query>,
  options?: Omit<
    UseQueryOptions<
      InferClientOutput<typeof sdk.admin.inventoryItems.query>,
      ClientError,
      InferClientOutput<typeof sdk.admin.inventoryItems.query>,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () => sdk.admin.inventoryItems.query({ ...query }),
    queryKey: inventoryItemsQueryKeys.list(query),
    ...options,
  })

  return { ...data, ...rest }
}

export const useInventoryItem = (
  id: string,
  query?: Omit<
    InferClientInput<typeof sdk.admin.inventoryItems.$id.query>,
    "$id"
  >,
  options?: Omit<
    UseQueryOptions<
      InventoryItemResponse,
      ClientError,
      InventoryItemResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.admin.inventoryItems.$id.query({ $id: id, ...query }),
    queryKey: inventoryItemsQueryKeys.detail(id, query),
    ...options,
  })

  return { ...data, ...rest }
}

export const useCreateInventoryItem = (
  options?: UseMutationOptions<
    HttpTypes.AdminInventoryItemResponse,
    ClientError,
    HttpTypes.AdminCreateInventoryItem
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload: HttpTypes.AdminCreateInventoryItem) =>
      sdk.admin.inventoryItems.mutate(payload),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useUpdateInventoryItem = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminInventoryItemResponse,
    ClientError,
    HttpTypes.AdminUpdateInventoryItem
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload: HttpTypes.AdminUpdateInventoryItem) =>
      sdk.admin.inventoryItems.$id.mutate({ $id: id, ...payload }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.detail(id),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useDeleteInventoryItem = (
  id: string,
  options?: UseMutationOptions<
    HttpTypes.AdminInventoryItemDeleteResponse,
    ClientError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: () => sdk.admin.inventoryItems.$id.delete({ $id: id }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.detail(id),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useDeleteInventoryItemLevel = (
  inventoryItemId: string,
  locationId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminInventoryLevelDeleteResponse,
    ClientError,
    void
  >
) => {
  return useMutation({
    ...options,
    mutationFn: () =>
      sdk.admin.inventoryItems.$id.locationLevels.$locationId.delete({
        $id: inventoryItemId,
        $locationId: locationId,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.detail(inventoryItemId),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemLevelsQueryKeys.detail(inventoryItemId),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useInventoryItemLevels = (
  inventoryItemId: string,
  query?: Omit<
    InferClientInput<typeof sdk.admin.inventoryItems.$id.locationLevels.query>,
    "$id"
  >,
  options?: Omit<
    UseQueryOptions<
      InventoryItemLevelsResponse,
      ClientError,
      InventoryItemLevelsResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) => {
  const { data, ...rest } = useQuery({
    queryFn: () =>
      sdk.admin.inventoryItems.$id.locationLevels.query({
        $id: inventoryItemId,
        ...query,
      }),
    queryKey: inventoryItemLevelsQueryKeys.list({
      ...(query || {}),
      inventoryItemId,
    }),
    ...options,
  })

  return { ...data, ...rest }
}

export const useUpdateInventoryLevel = (
  inventoryItemId: string,
  locationId: string,
  options?: UseMutationOptions<
    HttpTypes.AdminInventoryItemResponse,
    ClientError,
    HttpTypes.AdminUpdateInventoryLevel
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload: HttpTypes.AdminUpdateInventoryLevel) =>
      sdk.admin.inventoryItems.$id.locationLevels.$locationId.mutate({
        $id: inventoryItemId,
        $locationId: locationId,
        ...payload,
      }),
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.detail(inventoryItemId),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemLevelsQueryKeys.detail(inventoryItemId),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemLevelsQueryKeys.list({ inventoryItemId }),
      })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.details(),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useBatchInventoryItemLocationLevels = (
  inventoryItemId: string,
  options?: UseMutationOptions<
    InferClientOutput<typeof sdk.admin.inventoryItems.$id.locationLevels.batch.mutate>,
    ClientError,
    Omit<
      InferClientInput<typeof sdk.admin.inventoryItems.$id.locationLevels.batch.mutate>,
      "$id"
    >
  >
) => {
  return useMutation({
    ...options,
    mutationFn: (payload) => {
      return sdk.admin.inventoryItems.$id.locationLevels.batch.mutate({
        $id: inventoryItemId,
        ...payload,
        // force: true is required for admin batch endpoint to delete levels with stocked items
        force: !!payload?.delete?.length || payload.force,
      })
    },
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.detail(inventoryItemId),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemLevelsQueryKeys.detail(inventoryItemId),
      })
      queryClient.invalidateQueries({
        queryKey: inventoryItemLevelsQueryKeys.list({ inventoryItemId }),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useBatchInventoryItemsLocationLevels = (
  options?: UseMutationOptions<
    HttpTypes.AdminBatchInventoryItemsLocationLevelsResponse,
    ClientError,
    HttpTypes.AdminBatchInventoryItemsLocationLevels
  >
) => {
  return useMutation<
    HttpTypes.AdminBatchInventoryItemsLocationLevelsResponse,
    ClientError,
    HttpTypes.AdminBatchInventoryItemsLocationLevels
  >({
    ...options,
    mutationFn: (payload) => {
      return sdk.admin.inventoryItems.locationLevels.batch.mutate({
        ...payload,
      // force: true is required for admin batch endpoint to delete levels with stocked items
        force: !!payload?.delete?.length || payload.force,
      })
    },
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({
        queryKey: inventoryItemsQueryKeys.all,
      })
      queryClient.invalidateQueries({
        queryKey: variantsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, context)
    },
  })
}
