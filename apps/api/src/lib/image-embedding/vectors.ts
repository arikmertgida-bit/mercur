import { MedusaContainer } from '@medusajs/framework/types'

import { parseRows } from '../graph-schemas'
import { buildImageVectors, selectProductImages, StoredEmbedding, StoredEmbeddingSchema } from './plan'
import { type GraphList } from '../graph-list'
import { IMAGE_EMBEDDING_MODULE } from '../../modules/image-embedding'
import ImageEmbeddingService from '../../modules/image-embedding/service'

const ID_CHUNK = 500

type ProductWithImages = {
  id: string
  images?: GraphList<{ id: string; url: string; rank?: number | null }>
}

// product id -> `_vectors.image` value, from image_embedding only (never the model).
export async function loadProductImageVectors(
  container: MedusaContainer,
  products: ProductWithImages[]
): Promise<Map<string, number[][] | null>> {
  const imagesByProduct = new Map(
    products.map((product) => [product.id, selectProductImages(product.images)])
  )
  const imageIds = [...imagesByProduct.values()].flatMap((images) => images.map((image) => image.id))

  const rowsByImageId = new Map<string, StoredEmbedding>()
  if (imageIds.length) {
    const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
    const chunks = Array.from({ length: Math.ceil(imageIds.length / ID_CHUNK) }, (_, i) =>
      imageIds.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK)
    )
    const pages = await Promise.all(
      chunks.map((chunk) =>
        service.listImageEmbeddings(
          { image_id: chunk },
          { select: ['id', 'image_id', 'product_id', 'url', 'model_version', 'vector', 'skip_reason'] }
        )
      )
    )
    pages
      .flatMap((page) => parseRows(StoredEmbeddingSchema, page))
      .forEach((row) => rowsByImageId.set(row.image_id, row))
  }

  return new Map(
    [...imagesByProduct.entries()].map(([productId, images]) => [
      productId,
      buildImageVectors(images, rowsByImageId),
    ])
  )
}
