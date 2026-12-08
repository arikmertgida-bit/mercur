import type { Readable } from 'node:stream'

export class BodyTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`request body exceeds ${maxBytes} bytes`)
    this.name = 'BodyTooLargeError'
  }
}

export class BodyAbortedError extends Error {
  constructor() {
    super('request body was not received completely')
    this.name = 'BodyAbortedError'
  }
}

type BodySource = Readable & { headers: Record<string, string | string[] | undefined> }

function declaredLength(source: BodySource): number | null {
  const header = source.headers['content-length']
  if (typeof header !== 'string') {
    return null
  }
  const value = Number(header)
  return Number.isInteger(value) && value >= 0 ? value : null
}

// Collects the body in memory only and stops keeping bytes once it passes
// `maxBytes`. The rest of an oversized body is drained as it arrives (resume,
// never destroy), so the client still reads our 413 instead of a connection
// reset; the server's requestTimeout bounds a client that keeps sending.
export function readBodyWithLimit(source: BodySource, maxBytes: number): Promise<Buffer> {
  const declared = declaredLength(source)
  if (declared !== null && declared > maxBytes) {
    source.resume()
    return Promise.reject(new BodyTooLargeError(maxBytes))
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    let received = 0
    let settled = false

    const cleanup = (): void => {
      source.off('data', onData)
      source.off('end', onEnd)
      source.off('error', onFailure)
      source.off('aborted', onFailure)
      source.off('close', onClose)
    }

    const fail = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      chunks.length = 0
      source.resume()
      reject(error)
    }

    const onData = (chunk: Buffer): void => {
      received += chunk.length
      if (received > maxBytes) {
        fail(new BodyTooLargeError(maxBytes))
        return
      }
      chunks.push(chunk)
    }

    const onEnd = (): void => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      resolve(Buffer.concat(chunks, received))
    }

    const onFailure = (): void => {
      fail(new BodyAbortedError())
    }

    // A socket closed before 'end' means the client went away mid-upload.
    const onClose = (): void => {
      if (!source.readableEnded) {
        fail(new BodyAbortedError())
      }
    }

    source.on('data', onData)
    source.on('end', onEnd)
    source.on('error', onFailure)
    source.on('aborted', onFailure)
    source.on('close', onClose)
  })
}
