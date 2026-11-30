// The entry for a build worker's own module: no React, no physics. See `serveBuilds`.
export type { BuildReply, BuildRequest } from './build-worker'
export { serveBuilds } from './build-worker'
