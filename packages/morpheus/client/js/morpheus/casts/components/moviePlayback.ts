import {
  startMediaPlayback,
  type MediaPlaybackResult,
  type PlayableMedia,
} from './mediaPlayback'

interface MovieMedia extends PlayableMedia {
  currentTime: number
  readonly ended: boolean
  readonly loop: boolean
  readonly paused?: boolean
  pause: () => void
}

// Scene activation is distinct from presentation: clearing a transition cover
// must not make a completed movie eligible to play again.
export function createMoviePlayback(
  media: MovieMedia,
  startTime = 0,
  onComplete?: () => void
) {
  let activation: string | undefined
  let lifetime = new AbortController()
  let previouslyActivated = false
  let completed = false

  // A one-frame movie can already be at its end by the time buffering
  // finishes. Both that path and the later ended event own the same action.
  function complete() {
    if (completed || activation === undefined) return
    completed = true
    onComplete?.()
  }

  return {
    async play(
      key: string,
      beforePlay: () => void
    ): Promise<MediaPlaybackResult> {
      if (activation !== key) {
        if (previouslyActivated) {
          lifetime.abort()
          lifetime = new AbortController()
          media.currentTime = startTime
        }
        activation = key
        previouslyActivated = true
        completed = false
      }
      if (!media.loop && (completed || media.ended)) {
        complete()
        return 'completed'
      }
      if (media.paused === false && !media.ended) return 'started'
      beforePlay()
      return startMediaPlayback(media, undefined, lifetime.signal)
    },
    complete,
    end() {
      lifetime.abort()
      media.pause()
      activation = undefined
      completed = false
    },
  }
}
