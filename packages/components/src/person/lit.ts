// Apart from `spec.ts`, which needs three and `@runek/core`: the build runs in a worker, and
// whatever it imports is downloaded again for it (see `build.worker.ts`).

/**
 * A paint that starts with this mark shines by its own light: `build.ts` writes it into the
 * vertex colors `LIT_GAIN` times over, and the drawn material reads anything that bright as a
 * light instead of a surface. Only drawn figures have lit paint. The rest wear it as plain color.
 */
export const LIT = '!'
export const LIT_GAIN = 8
