import { BodyAbortedError, BodyTooLargeError } from './read-body'
import {
  REJECTION_REASON,
  RejectionReason,
  VisualSearchRejectedError,
  VisualSearchUnavailableError,
} from './client'

// Same cap as kayi_visual_search (visual-search/src/constants.ts). The
// storefront shrinks a photo to 1024 px JPEG first, so real uploads stay far
// below it.
export const MAX_SEARCH_IMAGE_BYTES = 5 * 1024 * 1024

export const IMAGE_SEARCH_LIMIT = 24

// Meilisearch's semantic score is derived from the cosine similarity, about
// (1 + cos) / 2, and SigLIP cosines run high, so 0.5 is only a floor. Measured
// live on a real product (5f-2b): four photos of it that were never uploaded
// scored 0.898-0.960 against it, six unrelated photos (scenes, banners) topped
// out at 0.751-0.815 against the catalog. 0.85 sits in that gap, leaning to
// recall: missing the product hurts more than one weak extra at the bottom of
// a ranked list. Re-measure when the catalog grows; numbers in
// s39-tools\5f\tasarim.md ("5f-2b eşik ölçümü").
export const IMAGE_SEARCH_SCORE_THRESHOLD = 0.85

export const IMAGE_SEARCH_ERROR = {
  emptyBody: 'image_empty',
  tooLarge: 'image_too_large',
  unsupportedType: 'image_unsupported_type',
  invalidImage: 'image_invalid',
  bodyAborted: 'image_upload_aborted',
  unavailable: 'image_search_unavailable',
  invalidQuery: 'invalid_query',
  rateLimited: 'image_search_rate_limited',
} as const

export type ImageSearchErrorType = (typeof IMAGE_SEARCH_ERROR)[keyof typeof IMAGE_SEARCH_ERROR]

export type ImageSearchHttpError = {
  status: number
  type: ImageSearchErrorType
  message: string
  // Only a reason code ever reaches the log: never the image or a vector.
  logReason: string
}

const HTTP_STATUS = {
  badRequest: 400,
  payloadTooLarge: 413,
  unsupportedMediaType: 415,
  unprocessable: 422,
  unavailable: 503,
} as const

const REJECTION_STATUS: Record<RejectionReason, Omit<ImageSearchHttpError, 'logReason'>> = {
  [REJECTION_REASON.tooLarge]: {
    status: HTTP_STATUS.payloadTooLarge,
    type: IMAGE_SEARCH_ERROR.tooLarge,
    message: 'The image is too large.',
  },
  [REJECTION_REASON.unsupported]: {
    status: HTTP_STATUS.unsupportedMediaType,
    type: IMAGE_SEARCH_ERROR.unsupportedType,
    message: 'Only JPEG, PNG and WebP images are supported.',
  },
  [REJECTION_REASON.invalidImage]: {
    status: HTTP_STATUS.unprocessable,
    type: IMAGE_SEARCH_ERROR.invalidImage,
    message: 'The image could not be read.',
  },
}

export const EMPTY_BODY_ERROR: ImageSearchHttpError = {
  status: HTTP_STATUS.badRequest,
  type: IMAGE_SEARCH_ERROR.emptyBody,
  message: 'No image was sent.',
  logReason: 'empty_body',
}

export const UNSUPPORTED_TYPE_ERROR: ImageSearchHttpError = {
  status: HTTP_STATUS.unsupportedMediaType,
  type: IMAGE_SEARCH_ERROR.unsupportedType,
  message: REJECTION_STATUS[REJECTION_REASON.unsupported].message,
  logReason: 'unsupported_media_type',
}

export const INVALID_QUERY_ERROR: ImageSearchHttpError = {
  status: HTTP_STATUS.badRequest,
  type: IMAGE_SEARCH_ERROR.invalidQuery,
  message: 'country_code must be a two-letter country code.',
  logReason: 'invalid_query',
}

// Maps everything the upload and the embedding call can throw to the answer
// the customer gets. Anything else is not ours to translate and goes to the
// default error handler (500).
export function toImageSearchHttpError(error: Error): ImageSearchHttpError | null {
  if (error instanceof BodyTooLargeError) {
    return { ...REJECTION_STATUS[REJECTION_REASON.tooLarge], logReason: 'body_too_large' }
  }
  if (error instanceof BodyAbortedError) {
    return {
      status: HTTP_STATUS.badRequest,
      type: IMAGE_SEARCH_ERROR.bodyAborted,
      message: 'The image upload did not complete.',
      logReason: 'body_aborted',
    }
  }
  if (error instanceof VisualSearchRejectedError) {
    return { ...REJECTION_STATUS[error.reason], logReason: error.code }
  }
  if (error instanceof VisualSearchUnavailableError) {
    return {
      status: HTTP_STATUS.unavailable,
      type: IMAGE_SEARCH_ERROR.unavailable,
      message: 'Image search is not available right now. Please try again later.',
      logReason: error.reason,
    }
  }
  return null
}
