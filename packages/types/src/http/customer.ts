import { HttpTypes, PaginatedResponse } from "@medusajs/types"

// Serialized like the admin customer routes: Medusa's HTTP shapes.
export type VendorCustomer = HttpTypes.AdminCustomer
export type VendorCustomerGroup = HttpTypes.AdminCustomerGroup

export interface VendorCustomerResponse {
  /**
   * The customer's details.
   */
  customer: VendorCustomer
}

export type VendorCustomerListResponse = PaginatedResponse<{
  /**
   * The list of customers.
   */
  customers: VendorCustomer[]
}>

export interface VendorCustomerGroupResponse {
  /**
   * The customer group's details.
   */
  customer_group: VendorCustomerGroup
}

export type VendorCustomerGroupListResponse = PaginatedResponse<{
  /**
   * The list of customer groups.
   */
  customer_groups: VendorCustomerGroup[]
}>

export interface VendorCustomerGroupDeleteResponse {
  /**
   * The ID of the deleted customer group.
   */
  id: string
  /**
   * The type of the deleted object.
   */
  object: "customer_group"
  /**
   * Whether the customer group was deleted.
   */
  deleted: boolean
}
