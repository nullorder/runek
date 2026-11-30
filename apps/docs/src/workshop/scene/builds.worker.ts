// Builds for a streamed world played in the workshop, off the main thread (see `serveBuilds`).
import './worker-globals'
import { registry } from '@runek/components'
import { serveBuilds } from '@runek/core/worker'

serveBuilds(registry)
