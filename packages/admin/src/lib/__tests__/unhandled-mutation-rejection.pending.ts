// Uncaught mutateAsync calls per file left for 9h-5: 3 files, 3 calls.
// The lock fails when a file gains a call or a listed file is fixed and not removed.
export const PENDING_9H5: Record<string, number> = {
  "packages/admin/src/pages/locations/location-list/components/location-list-item/location-list-item.tsx": 1,
  "packages/admin/src/pages/regions/region-list/components/region-list-table/region-list-table.tsx": 1,
  "packages/admin/src/pages/sales-channels/sales-channel-list/components/sales-channel-list-table.tsx": 1,
}
