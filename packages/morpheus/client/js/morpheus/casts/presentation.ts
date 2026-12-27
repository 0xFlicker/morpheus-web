import { isCastActive, type Gamestates } from '../gamestate/isActive'
import { isControlledMovieCast, isVisualSpecialCast } from './matchers'
import type { Cast, Scene } from './types'

export type SceneRenderer = 'webgl' | 'special'

export interface ScenePresentationRequest {
  sceneId: number
  token: number
}

export function coversAuthoredStage(cast: Cast): boolean {
  if (!isVisualSpecialCast(cast)) return false
  const scale = Math.max(1, cast.scale ?? 1)
  const location = isControlledMovieCast(cast)
    ? cast.controlledLocation
    : cast.location
  const { x, y } = location ?? { x: 0, y: 0 }
  return (
    x <= 0 &&
    y <= 0 &&
    (x + (cast.width ?? 640 / scale)) * scale >= 640 &&
    (y + (cast.height ?? 400 / scale)) * scale >= 400
  )
}

export function isFlatVisual(cast: Cast, scene: Scene) {
  return (
    isVisualSpecialCast(cast) &&
    !(scene.sceneType === 1 && isControlledMovieCast(cast))
  )
}

export function getScenePresentationRenderers(
  scene: Scene,
  gamestates: Gamestates
): ReadonlySet<SceneRenderer> {
  const renderers = new Set<SceneRenderer>()

  for (const cast of scene.casts) {
    if (!isCastActive({ cast, gamestates })) {
      continue
    }
    if (cast.__t === 'PanoCast') {
      renderers.add('webgl')
    }
    if (isFlatVisual(cast, scene)) {
      renderers.add('special')
    }
  }

  return renderers
}

export function areRequiredRenderersReady(
  required: ReadonlySet<SceneRenderer>,
  ready: ReadonlySet<SceneRenderer>
): boolean {
  for (const renderer of required) {
    if (!ready.has(renderer)) {
      return false
    }
  }
  return true
}
