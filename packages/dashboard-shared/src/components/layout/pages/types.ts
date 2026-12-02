import type { Permission } from "@mercurjs/dashboard-sdk"
import { ReactNode } from "react"

export interface PageProps<TData> {
  children: ReactNode
  data?: TData
  showJSON?: boolean
  showMetadata?: boolean
  /** The permission of the metadata edit route; without it the link is disabled. */
  metadataPermission?: Permission
  hasOutlet?: boolean
}
