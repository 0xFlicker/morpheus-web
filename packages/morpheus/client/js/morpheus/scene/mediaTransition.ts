import { isMovieSpecialCast } from '../casts/matchers'
import type { Cast, PanoAnim } from '../casts/types'
import { transitionAngleToPanoramaYaw } from './transitionAngle'
import {
  isNavigableSceneTarget,
  TRANSITION_SCENE_SENTINEL,
} from './transitionTarget'
import type { SceneTransitionRequest } from './types'

function isPanoAnimation(cast: Cast): cast is PanoAnim {
  return cast.__t === 'PanoAnim'
}

// CMovieCast packs the dissolve flag into bit 30. Negative actions are
// playback instructions (loop or loop from a frame), never scene numbers.
export function mediaTransition(
  cast: Cast,
  currentSceneId: number
): SceneTransitionRequest | undefined {
  if (!isMovieSpecialCast(cast) && !isPanoAnimation(cast)) return
  if (!(cast.actionAtEnd > 0)) return
  const sceneId = cast.actionAtEnd & TRANSITION_SCENE_SENTINEL
  if (!isNavigableSceneTarget(sceneId, currentSceneId)) return
  return {
    sceneId,
    dissolve: (cast.actionAtEnd & 0x40000000) !== 0,
    startAngle: isMovieSpecialCast(cast)
      ? transitionAngleToPanoramaYaw(cast.angleAtEnd)
      : undefined,
    sourceCastId: cast.castId,
  }
}
