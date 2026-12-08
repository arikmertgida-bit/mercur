export type DiscountHistoryGap = {
  product_id: string
  product_title: string
  missing_days: number
  // Istanbul calendar day, YYYY-MM-DD.
  earliest_start_date: string
}
