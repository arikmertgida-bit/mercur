import { useRequiredParam } from "@mercurjs/dashboard-shared"
// Route: /inventory/:id/metadata/edit
import { useInventoryItem, useUpdateInventoryItem } from "@hooks/api"
import { MetadataForm } from "@components/forms/metadata-form"

export const Component = () => {
  const id = useRequiredParam("id")
  const { inventory_item, isPending, isError, error } = useInventoryItem(id)
  const { mutateAsync, isPending: isMutating } = useUpdateInventoryItem(id)

  if (isError) throw error

  return (
    <MetadataForm
      isPending={isPending}
      isMutating={isMutating}
      hook={mutateAsync}
      metadata={inventory_item?.metadata}
    />
  )
}
