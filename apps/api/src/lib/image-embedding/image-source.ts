// Product image URLs point at our MinIO bucket through whichever public host
// was configured when the image was uploaded (localhost:9002, the gateway's
// /kayi-media/, later the real domain). Only the object key matters: the
// bytes are read with the S3 client on the internal network, never by
// fetching the URL. A URL outside our bucket yields null and is not embedded.
export function minioKeyFromImageUrl(url: string, bucket: string): string | null {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return null
  }
  const prefix = `/${bucket}/`
  if (!pathname.startsWith(prefix)) {
    return null
  }
  const encodedKey = pathname.slice(prefix.length)
  if (!encodedKey) {
    return null
  }
  try {
    const key = encodedKey.split('/').map(decodeURIComponent).join('/')
    return key.split('/').some((segment) => segment === '..' || segment === '') ? null : key
  } catch {
    return null
  }
}
