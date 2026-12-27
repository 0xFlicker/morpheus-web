// The broker and browser must describe the same corrected, authored candidates.
// The browser still evaluates eligibility and executes the complete click chain.
import {
  getMorpheusMap,
  isInlineHotspot,
} from '../../morpheus/client/js/service/map.js'
import type { Comparator, UnresolvedScene } from 'morpheus/casts/types'
import {
  summarizeHotspot,
  type ClickHotspotMatchedHotspot,
} from '../src/lib/game-control-protocol.js'

const scenes = new Map<number, UnresolvedScene>()
for (const record of getMorpheusMap()) {
  if (record.type === 'Scene' && record.data.sceneId > 0) {
    scenes.set(record.data.sceneId, record.data)
  }
}

export interface HotspotInfo extends ClickHotspotMatchedHotspot {
  param1: number
  param2: number
  param3: number
  cursorShape: number
  initiallyEnabled: boolean
  comparators: Comparator[]
}

export interface ConnectedScene {
  sceneId: number
  fromHotspot: {
    bounds: { left: number; right: number; top: number; bottom: number }
    gesture: string
    actionType: string
  }
}

export interface SceneInfo {
  sceneId: number
  sceneType: number
  hotspots: HotspotInfo[]
  connectedScenes: ConnectedScene[]
}

function getConnectedScenesFromHotspots(
  hotspots: HotspotInfo[],
): ConnectedScene[] {
  const connectedMap = new Map<number, ConnectedScene>()

  for (const hotspot of hotspots) {
    if (hotspot.targetSceneId !== null && scenes.has(hotspot.targetSceneId)) {
      if (!connectedMap.has(hotspot.targetSceneId)) {
        connectedMap.set(hotspot.targetSceneId, {
          sceneId: hotspot.targetSceneId,
          fromHotspot: {
            bounds: hotspot.bounds,
            gesture: hotspot.gesture,
            actionType: hotspot.actionType,
          },
        })
      }
    }
  }

  return Array.from(connectedMap.values())
}

export function getSceneInfo(sceneId: number): SceneInfo | null {
  const scene = scenes.get(sceneId)
  if (!scene) {
    return null
  }

  const hotspots = scene.casts.filter(isInlineHotspot).map((cast) => ({
    ...summarizeHotspot(cast),
    param1: cast.param1,
    param2: cast.param2,
    param3: cast.param3,
    cursorShape: cast.cursorShapeWhenActive,
    initiallyEnabled: cast.initiallyEnabled,
    comparators: cast.comparators,
  }))
  const connectedScenes = getConnectedScenesFromHotspots(hotspots)

  return {
    sceneId: scene.sceneId,
    sceneType: scene.sceneType,
    hotspots,
    connectedScenes,
  }
}

export function getAllSceneIds(): number[] {
  return Array.from(scenes.keys())
}
