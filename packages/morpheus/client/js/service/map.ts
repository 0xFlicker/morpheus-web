import type { Hotspot, UnresolvedScene } from 'morpheus/casts/types'
import authoredMap from './morpheus.map.json' with { type: 'json' }
import type { MorpheusMap } from './types'

// The original web database applied these corrections after import. The
// bundled map is taken before that step. Keep the same definitions as the
// Apple loader (MorpheusMap.swift), without modifying the source document.
const destinations = new Map([
  [421057, 421065],
  [421049, 421065],
  [421058, 421061],
  [421051, 421061],
  [381001, 6003],
  [434001, 6004],
  [241001, 6002],
])

export function isInlineHotspot(
  entry: UnresolvedScene['casts'][number]
): entry is Hotspot {
  return Object.hasOwn(entry, 'gesture') && Object.hasOwn(entry, 'param1')
}

function correctedHotspots({ sceneId, casts }: UnresolvedScene) {
  return casts.flatMap((cast): UnresolvedScene['casts'] => {
    if (!isInlineHotspot(cast)) return [cast]
    if (sceneId === 415050) {
      // Keep the ladder latched until the player operates it. The separate
      // full-stage reset for the cart's position remains in the click chain.
      if (
        cast.type === 9 &&
        cast.param1 === 1448 &&
        cast.rectTop === 0 &&
        cast.rectLeft === 0 &&
        cast.rectBottom === 400 &&
        cast.rectRight === 640
      )
        return []
      if (cast.param1 === 421040 && !cast.comparators.length) {
        return [
          {
            ...cast,
            comparators: [{ gameStateId: 1448, testType: 0, value: 0 }],
          },
        ]
      }
    }
    if (sceneId === 2510 && cast.param1 === 496 && !cast.comparators.length) {
      return [{ ...cast, gesture: 6 }]
    }
    return [cast]
  })
}

function loadRecord(record: MorpheusMap): MorpheusMap {
  switch (record.type) {
    case 'GameState': {
      const state = record.data
      if (
        state.stateId >= 8006 &&
        state.stateId <= 8008 &&
        state.maxValue === 6
      ) {
        return { type: record.type, data: { ...state, maxValue: 5 } }
      }
      break
    }
    case 'Scene':
      if (record.data.sceneId === 415050 || record.data.sceneId === 2510) {
        return {
          type: record.type,
          data: { ...record.data, casts: correctedHotspots(record.data) },
        }
      }
      break
    case 'MovieSpecialCast': {
      const { castId, actionAtEnd } = record.data
      const nextSceneId = destinations.get(castId)
      if (nextSceneId !== undefined) {
        return {
          type: record.type,
          data: {
            ...record.data,
            nextSceneId,
            actionAtEnd:
              actionAtEnd > 0
                ? (actionAtEnd & 0x40000000) | nextSceneId
                : actionAtEnd,
          },
        }
      }
      break
    }
  }
  return record
}

const records = authoredMap.map(loadRecord)

export function getMorpheusMap(): MorpheusMap[] {
  return records
}
