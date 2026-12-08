// The only uncaught mutateAsync calls left in the admin panel: 3 files, 3 calls.
// None of them is reachable: no page in the route map renders them (9f-3b
// orphan list), so they are kept as they are until they are removed.
// The lock fails when a file gains a call or a listed file is fixed and not removed.
export const UNROUTED_UNCAUGHT: Record<string, number> = {
  "packages/admin/src/pages/locations/location-list/components/location-list-item/location-list-item.tsx": 1,
  "packages/admin/src/pages/regions/region-list/components/region-list-table/region-list-table.tsx": 1,
  "packages/admin/src/pages/sales-channels/sales-channel-list/components/sales-channel-list-table.tsx": 1,
}
