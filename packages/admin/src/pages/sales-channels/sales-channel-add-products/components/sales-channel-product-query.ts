type ProductTableSearchParams = {
  fields?: string
}

const SALES_CHANNELS_FIELD = "*sales_channels"

// The table query already carries `fields`; the sales channels are appended so
// a product that is already in the channel can be shown as not selectable.
export const withSalesChannelFields = <T extends ProductTableSearchParams>(
  searchParams: T
): Omit<T, "fields"> & { fields: string } => ({
  ...searchParams,
  fields: searchParams.fields
    ? `${searchParams.fields},${SALES_CHANNELS_FIELD}`
    : SALES_CHANNELS_FIELD,
})
