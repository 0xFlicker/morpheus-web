import { Cast, Comparator, Gamestate, Hotspot } from '../casts/types'
import { TEST_TYPES } from '../constants'

export interface Gamestates {
  byId(id: number | null): Gamestate
}

function doCompare({
  comparator: { gameStateId, testType, value },
  gamestates,
}: {
  comparator: Comparator
  gamestates: Gamestates
}) {
  const gs = gamestates.byId(gameStateId)
  if (!gs) {
    throw new Error(`Gamestate with id ${gameStateId} not found`)
  }
  const gsValue = gs.value
  switch (TEST_TYPES[testType]) {
    case 'EqualTo':
      return gsValue === value
    case 'NotEqualTo':
      return gsValue !== value
    case 'GreaterThan':
      return gsValue > value
    case 'LessThan':
      return gsValue < value
    default:
      return true
  }
}

export function isCastActive({
  cast,
  gamestates,
}: {
  cast: Cast
  gamestates: Gamestates
}) {
  const { initiallyEnabled = true, comparators = [] } = cast
  let result = true
  for (let i = 0; i < comparators.length; i++) {
    const comparator = comparators[i]
    if (
      !doCompare({
        comparator,
        gamestates,
      })
    ) {
      result = false
      break
    }
  }
  if (!initiallyEnabled) {
    result = !result
  }
  return result
}

function isHotspot(cast: Cast): cast is Hotspot {
  return (
    cast.__t === 'Hotspot' ||
    (Object.hasOwn(cast, 'gesture') && Object.hasOwn(cast, 'param1'))
  )
}

export function isHotspotActive({
  cast,
  gamestates,
}: {
  cast: Hotspot
  gamestates: Gamestates
}) {
  return (
    isCastActive({ cast, gamestates }) &&
    (cast.type !== 1000 || gamestates.byId(2123 + cast.param1 - 1).value !== 0)
  )
}

export function isActive({
  cast,
  gamestates,
}: {
  cast: Cast
  gamestates: Gamestates
}) {
  return isHotspot(cast)
    ? isHotspotActive({ cast, gamestates })
    : isCastActive({ cast, gamestates })
}
