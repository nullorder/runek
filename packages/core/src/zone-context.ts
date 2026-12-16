import { createContext, useContext } from 'react'
import { OUTSIDE } from './zone-visibility'

/** The zone a component sits in (`OUTSIDE` when none), and how ids are scoped where it is. */
export interface ZoneScope {
  zone: string
  /** Prefix for zone ids declared here: a composite instance's, so each instance has its own. */
  prefix: string
  /** What `outside` means here: the zone around the composite instance. */
  around: string
}

export const ZoneContext = createContext<ZoneScope>({ zone: OUTSIDE, prefix: '', around: OUTSIDE })

/** The id of the zone this component is in, or `OUTSIDE`. */
export function useZoneId(): string {
  return useContext(ZoneContext).zone
}
