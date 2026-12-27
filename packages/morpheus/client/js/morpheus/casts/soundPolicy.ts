import { isCastActive, type Gamestates } from '../gamestate/isActive'
import { isControlledMovieCast, isMovieSpecialCast } from './matchers'
import type {
  Cast,
  ControlledMovieCast,
  MovieSpecialCast,
  Scene,
  SoundCast,
  SupportedSoundCasts,
} from './types'

export function isSoundCast(cast: Cast): cast is SoundCast {
  return cast.__t === 'SoundCast'
}

export function isAudioMovieCast(
  cast: Cast
): cast is MovieSpecialCast | ControlledMovieCast {
  return (
    (isMovieSpecialCast(cast) || isControlledMovieCast(cast)) && cast.audioOnly
  )
}

/**
 * SoundCast is the engine's background-music cast. The original C++ runtime
 * forces every SoundCast to loop, so missing or false serialized `looping`
 * values must not turn background music into a one-shot clip.
 */
export function isLoopingAudioCast(cast: SupportedSoundCasts): boolean {
  return isSoundCast(cast) || (isMovieSpecialCast(cast) && cast.looping)
}

// Only the current scene owns sound. A background layer can be retained
// for its image after its audio has left the active scene. Shared cast IDs
// keep their existing player across scenes.
export function getStageSoundCasts({
  activeScene,
  gamestates,
}: {
  activeScene: Scene
  gamestates: Gamestates
}): SupportedSoundCasts[] {
  return activeScene.casts.filter(
    (cast): cast is SupportedSoundCasts =>
      (isSoundCast(cast) || isAudioMovieCast(cast)) &&
      isCastActive({ cast, gamestates })
  )
}
