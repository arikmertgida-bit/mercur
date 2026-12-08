import { z } from 'zod'

export const StoreImageSearchParams = z.object({
  country_code: z
    .string()
    .regex(/^[a-z]{2}$/i)
    .transform((value) => value.toLowerCase()),
})

export type StoreImageSearchParamsType = z.infer<typeof StoreImageSearchParams>
