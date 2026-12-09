import { model } from "@medusajs/framework/utils"

import { PASS_PHASE } from "../constants"

// One full walk of the catalogue for a model version: the first fill, or the
// re-embedding after the model changed. `cursor` is the last id finished in
// the current phase, so a restarted backend resumes there. Once
// `completed_at` is set the job no longer walks anything for this model.
const ImageEmbeddingPass = model
  .define("image_embedding_pass", {
    id: model.id({ prefix: "imgembpass" }).primaryKey(),
    model_version: model.text(),
    phase: model.enum([PASS_PHASE.products, PASS_PHASE.sweep]).default(PASS_PHASE.products),
    cursor: model.text().nullable(),
    completed_at: model.dateTime().nullable(),
  })
  .indexes([
    { name: "IDX_image_embedding_pass_model_version_unique", on: ["model_version"], unique: true },
  ])

export default ImageEmbeddingPass
