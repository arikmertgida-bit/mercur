import { model } from "@medusajs/framework/utils"

import { PENDING_REASON } from "../constants"

// A product whose vectors a subscriber could not bring up to date (visual
// search service down, image unreadable, removal failed). The job works this
// queue instead of walking the catalogue. `marks` grows each time the product
// is queued again, so the job only removes the row it actually finished;
// `attempts` grows on every unfinished try and moves the row to the back.
const ImageEmbeddingPending = model
  .define("image_embedding_pending", {
    id: model.id({ prefix: "imgembpend" }).primaryKey(),
    product_id: model.text(),
    reason: model.enum([PENDING_REASON.embedFailed, PENDING_REASON.removeFailed]),
    marks: model.number().default(0),
    attempts: model.number().default(0),
  })
  .indexes([
    { name: "IDX_image_embedding_pending_product_id_unique", on: ["product_id"], unique: true },
    { name: "IDX_image_embedding_pending_updated_at", on: ["updated_at"] },
  ])

export default ImageEmbeddingPending
