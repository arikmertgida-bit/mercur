import { MedusaService } from "@medusajs/framework/utils"
import ImageEmbedding from "./models/image-embedding"
import ImageEmbeddingPass from "./models/image-embedding-pass"
import ImageEmbeddingPending from "./models/image-embedding-pending"

class ImageEmbeddingService extends MedusaService({
  ImageEmbedding,
  ImageEmbeddingPending,
  ImageEmbeddingPass,
}) {}

export default ImageEmbeddingService
