import { getMorpheusMap } from './map'
import type { Gamestate } from 'morpheus/casts/types'

// A newly created save contains the authored values. The live player overlays
// its device preferences when installing the slot.
export function fetchInitial(): Gamestate[] {
  return getMorpheusMap()
    .filter((m) => m.type === 'GameState')
    .map((m) => m.data)
}
