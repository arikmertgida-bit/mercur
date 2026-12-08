import { MiddlewareRoute } from '@medusajs/framework/http'

import {
  imageSearchHourRateLimiter,
  imageSearchMinuteRateLimiter,
} from '../../../../lib/rate-limit'

// The body is the raw image: Medusa's json/text/urlencoded parsers are off for
// this route and the handler reads it itself, in memory, with its own limit.
// The limiters run first, so a refused request is never buffered.
export const storeSearchImageMiddlewares: MiddlewareRoute[] = [
  {
    method: ['POST'],
    matcher: '/store/search/image',
    bodyParser: false,
    middlewares: [imageSearchMinuteRateLimiter, imageSearchHourRateLimiter],
  },
]
