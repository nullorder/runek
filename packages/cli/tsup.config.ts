import { defineConfig } from 'tsup'

// The CLI itself is plain tsc output (see tsconfig.build.json). This adds one file: core's
// React-free `data` entry, bundled so `validate`, `check-world` and `runek mcp` can still check
// a world in a project that hasn't installed @runek/core yet.
export default defineConfig({
  entry: { 'core-data': '../core/src/data.ts' },
  format: ['esm'],
  outDir: 'dist',
  clean: false,
  dts: false,
  target: 'es2022',
  platform: 'node',
})
