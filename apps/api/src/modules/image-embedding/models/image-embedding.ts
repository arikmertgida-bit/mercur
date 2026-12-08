import { model } from "@medusajs/framework/utils"

// One row per PRODUCT image (never a customer's search photo). `vector` is the
// 768-float embedding from kayi_visual_search, kept so a stock, campaign or
// seller reindex can write `_vectors.image` without running the model again.
// A row with `skip_reason` and no vector marks an image the model refused
// (unsupported type, too large, undecodable), so it is not retried every run.
const ImageEmbedding = model
  .define("image_embedding", {
    id: model.id({ prefix: "imgemb" }).primaryKey(),
    image_id: model.text(),
    product_id: model.text(),
    url: model.text(),
    model_version: model.text(),
    vector: model.json<number[]>().nullable(),
    skip_reason: model.text().nullable(),
  })
  .indexes([
    { name: "IDX_image_embedding_image_id_unique", on: ["image_id"], unique: true },
    { name: "IDX_image_embedding_product_id", on: ["product_id"] },
  ])

export default ImageEmbedding
