// SigLIP 2 base vision tower output, L2-normalized (visual-search/).
export const EMBEDDING_DIMENSIONS = 768

// Meilisearch embedder name on the `products` index (userProvided source).
export const IMAGE_EMBEDDER = 'image'

// Every product image counts (variant images are product images), in their
// display order, up to this many per product.
export const MAX_IMAGES_PER_PRODUCT = 10

export const IMAGE_MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
} as const

export type ImageMime = (typeof IMAGE_MIME)[keyof typeof IMAGE_MIME]

// Same signatures as visual-search/src/image/detect-type.ts: the type is read
// from the bytes, never from a header or a file name.
export function detectImageMime(bytes: Buffer): ImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return IMAGE_MIME.jpeg
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return IMAGE_MIME.png
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return IMAGE_MIME.webp
  }
  return null
}
