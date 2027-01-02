import { useEffect, useMemo, useState } from 'react'
import type { BuildWorkerFactory } from './build-worker'
import { GroundContext } from './context'
import { createGroundIndex, type GroundIndex } from './ground'
import { World, type WorldProps } from './World'
import { WorldAbout } from './WorldAbout'
import { WorldNodes } from './WorldNodes'
import type { ComponentRegistry, WorldData } from './world-data'

export interface WorldRendererProps
  extends Omit<
    WorldProps,
    | 'children'
    | 'unit'
    | 'gravity'
    | 'palette'
    | 'luminance'
    | 'fog'
    | 'time'
    | 'timezone'
    | 'avatar'
    | 'controls'
    | 'touch'
  > {
  data: WorldData
  registry: ComponentRegistry
  /** Override the world file's `stream` (e.g. `false` to mount everything while authoring). */
  stream?: WorldData['stream']
  /** Run a streamed world's component builds in a worker (see `WorldNodes`). */
  buildWorker?: BuildWorkerFactory
}

/** The world's ground index, rebuilt when the data changes, with its warnings logged once. */
export function useGroundIndex(data: WorldData, registry: ComponentRegistry): GroundIndex {
  const index = useMemo(() => createGroundIndex(data, registry), [data, registry])
  useEffect(() => {
    for (const warning of index.warnings) console.warn(warning)
  }, [index])
  return index
}

/** Render a `WorldData` object inside a `<World>`, resolving each node via the registry. */
export function WorldRenderer({
  data,
  registry,
  stream,
  buildWorker,
  input = true,
  ...worldProps
}: WorldRendererProps) {
  const [aboutOpen, setAboutOpen] = useState(false)
  const ground = useGroundIndex(data, registry)
  return (
    <>
      <World
        unit={data.unit}
        gravity={data.gravity}
        ground={data.ground}
        palette={data.palette}
        fonts={data.fonts}
        luminance={data.luminance}
        fog={data.fog}
        time={data.time}
        timezone={data.timezone}
        avatar={data.avatar}
        controls={data.controls}
        touch={data.touch}
        lod={data.lod}
        {...worldProps}
        input={input && !aboutOpen}
      >
        <GroundContext.Provider value={ground}>
          <WorldNodes
            nodes={data.nodes}
            registry={registry}
            ground={ground}
            stream={stream ?? data.stream}
            buildWorker={buildWorker}
          />
        </GroundContext.Provider>
      </World>
      <WorldAbout meta={data.meta} onOpenChange={setAboutOpen} />
    </>
  )
}
