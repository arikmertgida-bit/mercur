// These tests parse every source file of the package with the TypeScript
// compiler (~2 s idle, past 5 s when the machine is busy with a parallel
// build), so Vitest's 5 s unit-test default made them fail on load alone.
// The budget follows the work: it grows with the file count, not with a bug.
export const WHOLE_TREE_SCAN_TIMEOUT_MS = 60_000
