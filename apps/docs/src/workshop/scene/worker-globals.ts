// Vite's React refresh runtime, which dev mode injects into every TSX module, reads `window`;
// a worker has only `self`. Imported first by the build worker. Production builds don't need it.
;(globalThis as { window?: unknown }).window ??= globalThis
