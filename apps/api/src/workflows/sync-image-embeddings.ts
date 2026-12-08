import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import {
  ImageEmbeddingWrite,
  deleteImageEmbeddingsStep,
  upsertImageEmbeddingsStep,
} from "./steps/sync-image-embeddings"

export type SyncImageEmbeddingsWorkflowInput = {
  writes: ImageEmbeddingWrite[]
  delete_ids: string[]
}

// Stores product-image vectors computed by kayi_visual_search (see
// lib/image-embedding/sync.ts, which runs the model before this workflow) and
// removes the rows of images a product no longer has.
export const syncImageEmbeddingsWorkflow = createWorkflow(
  "sync-image-embeddings",
  function (input: SyncImageEmbeddingsWorkflowInput) {
    const written = upsertImageEmbeddingsStep(input.writes)
    const deleted = deleteImageEmbeddingsStep(input.delete_ids)
    return new WorkflowResponse({ written, deleted })
  }
)
