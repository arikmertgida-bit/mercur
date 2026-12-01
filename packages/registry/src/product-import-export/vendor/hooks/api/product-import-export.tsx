import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { UseMutationOptions } from "@tanstack/react-query"
import { queryKeysFactory } from "@mercurjs/dashboard-shared"
import { ClientError } from "@mercurjs/client"
import { client } from "../../lib/client"

const PRODUCTS_QUERY_KEY = "vendor_products" as const
export const productsQueryKeys = queryKeysFactory(PRODUCTS_QUERY_KEY)

type ImportProductsResponse = { summary: { created: number } }
type ExportProductsResponse = { url: string }

// The browser sets the multipart boundary itself; a hand-written
// `Content-Type` header has none and the server can't read the file.
export const importProductsFile = (file: File): Promise<ImportProductsResponse> => {
  const body = new FormData()
  body.append("file", file)

  return client.vendor.products.import.mutate({ fetchOptions: { body } })
}

export const useImportProducts = (
  options?: UseMutationOptions<ImportProductsResponse, ClientError, File>
) => {
  const queryClient = useQueryClient()

  return useMutation({
    ...options,
    mutationFn: importProductsFile,
    onSuccess: (data, variables, context) => {
      queryClient.invalidateQueries({ queryKey: productsQueryKeys.lists() })
      options?.onSuccess?.(data, variables, context)
    },
  })
}

export const useExportProducts = (
  options?: UseMutationOptions<ExportProductsResponse, ClientError, void>
) => {
  return useMutation({
    ...options,
    mutationFn: async () =>
      client.vendor.products.export.mutate(),
  })
}
