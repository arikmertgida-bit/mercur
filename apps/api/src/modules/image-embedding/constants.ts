// Why a product waits in image_embedding_pending for the image-embedding-sync job.
export const PENDING_REASON = {
  embedFailed: "embed_failed",
  removeFailed: "remove_failed",
} as const

export type PendingReason = (typeof PENDING_REASON)[keyof typeof PENDING_REASON]

// A full pass walks published products first, then the stored vectors.
export const PASS_PHASE = {
  products: "products",
  sweep: "sweep",
} as const

export type PassPhase = (typeof PASS_PHASE)[keyof typeof PASS_PHASE]
