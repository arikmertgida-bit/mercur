import { z } from "zod"

import { MediaSchema } from "../../../product-create/constants"

type Media = z.infer<typeof MediaSchema>

export const getDefaultMedia = (
  images: { id: string; url: string }[] | null | undefined,
  thumbnail: string | null | undefined
): Media[] => {
  const media: Media[] =
    images?.map((image) => ({
      id: image.id,
      url: image.url,
      isThumbnail: image.url === thumbnail,
      file: null,
    })) || []

  // A thumbnail that is not one of the product's images gets no id: saving
  // sends image ids back as existing ones, and a made-up id answers 404.
  if (thumbnail && !media.some((mediaItem) => mediaItem.url === thumbnail)) {
    media.unshift({
      url: thumbnail,
      isThumbnail: true,
      file: null,
    })
  }

  return media
}
