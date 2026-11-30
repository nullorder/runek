import { defineConfig } from 'tsup'

// Builds the published artifact only. In the monorepo, consumers (docs,
// components) read `src` directly via the workspace; `publishConfig` repoints
// npm consumers at this `dist`. Peer deps (react, three, @react-three/*, leva)
// are external by default. `leva` is reached only through the editor entry; the
// worker entry is what a build worker's own module imports.
export default defineConfig({
  entry: ['src/index.ts', 'src/data.ts', 'src/editor.ts', 'src/worker.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'es2022',
})
