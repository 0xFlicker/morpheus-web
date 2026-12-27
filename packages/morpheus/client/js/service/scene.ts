import type { Scene, UnresolvedScene, SceneCasts } from 'morpheus/casts/types'
import type { MorpheusMap } from './types'
import { getMorpheusMap } from './map'

function isReference(
  cast: UnresolvedScene['casts'][number]
): cast is { ref: { castId: number } } {
  return Object.hasOwn(cast, 'ref')
}

function indexMap(records: MorpheusMap[]) {
  const scenes = new Map<number, UnresolvedScene>()
  const media = new Map<number, SceneCasts>()
  for (const record of records) {
    if (record.type === 'Scene') scenes.set(record.data.sceneId, record.data)
    else if (record.type !== 'GameState') {
      media.set(record.data.castId, { ...record.data, __t: record.type })
    }
  }
  return { scenes, media }
}

// Retain cast identity across scenes, even when a file has several different
// casts with their own frame ranges, comparators or completion actions.
const bundled = getMorpheusMap()
const index = indexMap(bundled)

export async function fetch(
  sceneId: number,
  map: MorpheusMap[] = bundled
): Promise<Scene | undefined> {
  const { scenes, media } = map === bundled ? index : indexMap(map)
  const scene = scenes.get(sceneId)
  if (!scene) return undefined
  const seen = new Set<number>()
  const casts: SceneCasts[] = []
  for (const cast of scene.casts) {
    if (!isReference(cast)) {
      casts.push(cast)
      continue
    }
    const { castId } = cast.ref
    // Every inline hotspot shares ID zero. Deduplicate media references only.
    if (seen.has(castId)) continue
    seen.add(castId)
    const resolved = media.get(castId)
    if (!resolved)
      throw new Error(`Scene ${sceneId} references missing cast ${castId}`)
    casts.push(resolved)
  }
  return { ...scene, casts }
}
