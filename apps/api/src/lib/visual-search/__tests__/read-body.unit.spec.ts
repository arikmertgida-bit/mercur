import { PassThrough } from 'node:stream'

import { BodyAbortedError, BodyTooLargeError, readBodyWithLimit } from '../read-body'

type FakeRequest = PassThrough & { headers: Record<string, string | string[] | undefined> }

const makeRequest = (headers: Record<string, string> = {}): FakeRequest =>
  Object.assign(new PassThrough(), { headers })

describe('readBodyWithLimit', () => {
  it('returns the whole body when it fits', async () => {
    const req = makeRequest()
    const reading = readBodyWithLimit(req, 10)
    req.write(Buffer.from([1, 2, 3]))
    req.end(Buffer.from([4, 5]))
    await expect(reading).resolves.toEqual(Buffer.from([1, 2, 3, 4, 5]))
  })

  it('accepts a body of exactly the limit', async () => {
    const req = makeRequest()
    const reading = readBodyWithLimit(req, 4)
    req.end(Buffer.alloc(4, 7))
    await expect(reading).resolves.toHaveLength(4)
  })

  it('returns an empty buffer for an empty body', async () => {
    const req = makeRequest()
    const reading = readBodyWithLimit(req, 4)
    req.end()
    await expect(reading).resolves.toHaveLength(0)
  })

  it('stops at one byte over the limit and keeps draining instead of destroying the stream', async () => {
    const req = makeRequest()
    const reading = readBodyWithLimit(req, 4)
    req.write(Buffer.alloc(3))
    req.write(Buffer.alloc(2))
    await expect(reading).rejects.toBeInstanceOf(BodyTooLargeError)
    expect(req.destroyed).toBe(false)

    // The rest of the upload is still consumed and the stream ends normally.
    const ended = new Promise<void>((resolve) => req.once('end', resolve))
    req.write(Buffer.alloc(1024))
    req.end(Buffer.alloc(1024))
    await ended
    expect(req.readableEnded).toBe(true)
  })

  it('refuses a declared Content-Length over the limit before reading and drains the body', async () => {
    const req = makeRequest({ 'content-length': '5' })
    await expect(readBodyWithLimit(req, 4)).rejects.toBeInstanceOf(BodyTooLargeError)
    expect(req.destroyed).toBe(false)
    const ended = new Promise<void>((resolve) => req.once('end', resolve))
    req.end(Buffer.alloc(5))
    await ended
    expect(req.readableEnded).toBe(true)
  })

  it('ignores a Content-Length that is not a number and counts the real bytes', async () => {
    const req = makeRequest({ 'content-length': 'abc' })
    const reading = readBodyWithLimit(req, 4)
    req.end(Buffer.alloc(6))
    await expect(reading).rejects.toBeInstanceOf(BodyTooLargeError)
  })

  it('reports an upload that breaks off', async () => {
    const req = makeRequest()
    const reading = readBodyWithLimit(req, 10)
    req.write(Buffer.alloc(2))
    req.destroy()
    await expect(reading).rejects.toBeInstanceOf(BodyAbortedError)
  })
})
