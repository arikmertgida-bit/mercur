import { Module } from "@medusajs/framework/utils"
import ImageEmbeddingService from "./service"

export const IMAGE_EMBEDDING_MODULE = "imageEmbedding"

export default Module(IMAGE_EMBEDDING_MODULE, {
  service: ImageEmbeddingService,
})
