import { sdk } from "@lib/client"
import { CollectionIconItem, CollectionMediaItem } from "./types"

export type CollectionImagesPayload = {
  media?: {
    url: string
    is_thumbnail?: boolean
    is_banner?: boolean
    rank?: number
  }[]
  icon?: string | null
}

export type CollectionImagesUpload =
  | { ok: true; payload: CollectionImagesPayload }
  | { ok: false; message: string | null }

type CollectionImagesInput = {
  media?: CollectionMediaItem[]
  icon?: CollectionIconItem | null
}

/**
 * Resolve the create/update API payload for a collection's images: uploads any
 * pending File objects (media + icon) and keeps already-uploaded URLs as-is.
 *
 * `media` / `icon` are only included when provided, so callers can update the
 * gallery and the icon independently. A failed upload comes back as
 * `{ ok: false }` so the form shows it instead of rejecting out of submit.
 */
export const uploadCollectionImages = async (
  input: CollectionImagesInput
): Promise<CollectionImagesUpload> => {
  try {
    return { ok: true, payload: await resolveCollectionImages(input) }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : null }
  }
}

const resolveCollectionImages = async ({
  media,
  icon,
}: CollectionImagesInput): Promise<CollectionImagesPayload> => {
  const payload: CollectionImagesPayload = {}

  if (media !== undefined) {
    payload.media = await Promise.all(
      media.map(async (item, index) => {
        let url = item.url
        if (item.file) {
          const uploaded = await sdk.admin.uploads.mutate({
            files: [item.file],
          })
          url = uploaded.files?.[0]?.url ?? url
        }
        return {
          url,
          is_thumbnail: item.is_thumbnail,
          is_banner: item.is_banner,
          rank: index,
        }
      })
    )
  }

  if (icon !== undefined) {
    if (!icon) {
      payload.icon = null
    } else if (icon.file) {
      const uploaded = await sdk.admin.uploads.mutate({ files: [icon.file] })
      payload.icon = uploaded.files?.[0]?.url ?? icon.url
    } else {
      payload.icon = icon.url
    }
  }

  return payload
}
