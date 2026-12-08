import {
  REJECTION_REASON,
  VisualSearchRejectedError,
  VisualSearchUnavailableError,
} from '../client'
import { IMAGE_SEARCH_ERROR, toImageSearchHttpError } from '../image-search'
import { BodyAbortedError, BodyTooLargeError } from '../read-body'

describe('toImageSearchHttpError', () => {
  it.each([
    [new BodyTooLargeError(5), 413, IMAGE_SEARCH_ERROR.tooLarge, 'body_too_large'],
    [new BodyAbortedError(), 400, IMAGE_SEARCH_ERROR.bodyAborted, 'body_aborted'],
    [
      new VisualSearchRejectedError(REJECTION_REASON.tooLarge, 'too_many_pixels'),
      413,
      IMAGE_SEARCH_ERROR.tooLarge,
      'too_many_pixels',
    ],
    [
      new VisualSearchRejectedError(REJECTION_REASON.unsupported, 'unsupported_media_type'),
      415,
      IMAGE_SEARCH_ERROR.unsupportedType,
      'unsupported_media_type',
    ],
    [
      new VisualSearchRejectedError(REJECTION_REASON.invalidImage, 'invalid_image'),
      422,
      IMAGE_SEARCH_ERROR.invalidImage,
      'invalid_image',
    ],
    [new VisualSearchUnavailableError('busy'), 503, IMAGE_SEARCH_ERROR.unavailable, 'busy'],
    [new VisualSearchUnavailableError('timeout'), 503, IMAGE_SEARCH_ERROR.unavailable, 'timeout'],
    [
      new VisualSearchUnavailableError('unreachable', new Error('connect ECONNREFUSED')),
      503,
      IMAGE_SEARCH_ERROR.unavailable,
      'unreachable',
    ],
  ])('maps %s to %i', (error, status, type, logReason) => {
    expect(toImageSearchHttpError(error)).toEqual(
      expect.objectContaining({ status, type, logReason })
    )
  })

  it('leaves any other error to the default handler', () => {
    expect(toImageSearchHttpError(new Error('meilisearch down'))).toBeNull()
  })

  it('never puts the underlying error text into the log reason', () => {
    const mapped = toImageSearchHttpError(
      new VisualSearchUnavailableError('unreachable', new Error('secret detail'))
    )
    expect(mapped?.logReason).toBe('unreachable')
    expect(JSON.stringify(mapped)).not.toContain('secret detail')
  })
})
