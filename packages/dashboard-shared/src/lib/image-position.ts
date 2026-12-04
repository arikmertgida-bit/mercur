import { z } from "zod"

const PercentSchema = z
  .number()
  .min(0)
  .max(100)
  .transform((value): number => Math.round(value))

// Where a customer centred their profile photo inside its frame, saved by the
// storefront as customer metadata `avatar_position` (CSS object-position %).
export const ImagePositionSchema = z.object({ x: PercentSchema, y: PercentSchema })

export type ImagePosition = z.infer<typeof ImagePositionSchema>

export const parseImagePosition = <TValue,>(value: TValue): ImagePosition | null => {
  const parsed = ImagePositionSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export const toObjectPosition = (position: ImagePosition | null | undefined): string =>
  position ? `${position.x}% ${position.y}%` : "50% 50%"
