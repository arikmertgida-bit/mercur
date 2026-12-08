import { z } from 'zod'

import { EMBEDDING_DIMENSIONS, ImageMime } from './constants'

// kayi_visual_search lives on the internal-only inference-tier network, so
// every call here stays inside our own Docker network. The image bytes are
// sent once and never written anywhere on either side.
const EMBED_PATH = '/embed'
const HEALTH_PATH = '/health'
export const EMBED_TIMEOUT_MS = 20_000
const HEALTH_TIMEOUT_MS = 5_000

const EmbedResponseSchema = z.object({
  model_version: z.string().min(1),
  dimensions: z.literal(EMBEDDING_DIMENSIONS),
  vector: z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS),
})

const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  model_version: z.string().min(1),
})

const ErrorResponseSchema = z.object({ error: z.string() })

export type ImageEmbedding = z.infer<typeof EmbedResponseSchema>

export const REJECTION_REASON = {
  tooLarge: 'too_large',
  unsupported: 'unsupported',
  invalidImage: 'invalid_image',
} as const

export type RejectionReason = (typeof REJECTION_REASON)[keyof typeof REJECTION_REASON]

// The service is down, busy, timed out or answered something we cannot read:
// nothing is wrong with the image, the same request may work later.
export class VisualSearchUnavailableError extends Error {
  constructor(
    readonly reason: string,
    readonly underlying?: Error
  ) {
    super(
      `visual search service unavailable: ${reason}${underlying ? ` (${underlying.message})` : ''}`
    )
    this.name = 'VisualSearchUnavailableError'
  }
}

// The service refused this particular image; retrying it will not help.
export class VisualSearchRejectedError extends Error {
  constructor(
    readonly reason: RejectionReason,
    readonly code: string
  ) {
    super(`visual search service rejected the image: ${code}`)
    this.name = 'VisualSearchRejectedError'
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export type VisualSearchClientOptions = {
  baseUrl: string
  fetchImpl?: FetchLike
}

const rejectionFor = (status: number, code: string): VisualSearchRejectedError | null => {
  if (status === 413) {
    return new VisualSearchRejectedError(REJECTION_REASON.tooLarge, code)
  }
  if (status === 415) {
    return new VisualSearchRejectedError(REJECTION_REASON.unsupported, code)
  }
  if (status === 400 || status === 422) {
    return new VisualSearchRejectedError(REJECTION_REASON.invalidImage, code)
  }
  return null
}

const readErrorCode = async (response: Response): Promise<string> => {
  try {
    const parsed = ErrorResponseSchema.safeParse(await response.json())
    return parsed.success ? parsed.data.error : `http_${response.status}`
  } catch {
    return `http_${response.status}`
  }
}

const parseBody = async <T>(response: Response, schema: z.ZodType<T>): Promise<T> => {
  let parsed: z.ZodSafeParseResult<T>
  try {
    parsed = schema.safeParse(await response.json())
  } catch (error) {
    throw new VisualSearchUnavailableError(
      'invalid_json',
      error instanceof Error ? error : new Error(String(error))
    )
  }
  if (!parsed.success) {
    throw new VisualSearchUnavailableError('invalid_response')
  }
  return parsed.data
}

export class VisualSearchClient {
  private readonly baseUrl_: string
  private readonly fetch_: FetchLike

  constructor(options: VisualSearchClientOptions) {
    this.baseUrl_ = options.baseUrl.replace(/\/+$/, '')
    this.fetch_ = options.fetchImpl ?? ((url, init) => fetch(url, init))
  }

  private async request(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    try {
      return await this.fetch_(`${this.baseUrl_}${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error))
      const reason = err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timeout' : 'unreachable'
      throw new VisualSearchUnavailableError(reason, err)
    }
  }

  async embed(bytes: Buffer, mime: ImageMime): Promise<ImageEmbedding> {
    const response = await this.request(
      EMBED_PATH,
      {
        method: 'POST',
        headers: { 'Content-Type': mime },
        body: new Uint8Array(bytes),
      },
      EMBED_TIMEOUT_MS
    )

    if (!response.ok) {
      const code = await readErrorCode(response)
      throw rejectionFor(response.status, code) ?? new VisualSearchUnavailableError(code)
    }

    return parseBody(response, EmbedResponseSchema)
  }

  async modelVersion(): Promise<string> {
    const response = await this.request(HEALTH_PATH, { method: 'GET' }, HEALTH_TIMEOUT_MS)
    if (!response.ok) {
      throw new VisualSearchUnavailableError(await readErrorCode(response))
    }
    const health = await parseBody(response, HealthResponseSchema)
    return health.model_version
  }
}

let singleton: VisualSearchClient | null = null

export function getVisualSearchClient(): VisualSearchClient {
  if (singleton) {
    return singleton
  }
  const baseUrl = process.env.VISUAL_SEARCH_URL
  if (!baseUrl) {
    throw new Error('[visual-search] Missing required environment variable: VISUAL_SEARCH_URL')
  }
  singleton = new VisualSearchClient({ baseUrl })
  return singleton
}
