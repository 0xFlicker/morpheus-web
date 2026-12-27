import { mediaSourceFailed, type MediaPlaybackResult } from './mediaPlayback'
import { useMediaRetry } from '../hooks/useMediaRetry'
import React, { useRef, useLayoutEffect } from 'react'
import { useHDAssetsEnabled } from 'service/useHDAssetsEnabled'
import { getAssetUrl } from 'service/gamedb'
import { clipFrameRates } from 'service/clip-frame-rates'
import type { MovieSpecialCast } from '../types'
import { createMoviePlayback } from './moviePlayback'
import { clipTiming, observeClip } from './clipTiming'
import {
  waitForVideoFrames,
  type CancelVideoFrameWait,
} from './videoPresentation'

// The first compositor callback can still expose a decoder startup frame.
const MOVIE_PRESENTATION_FRAME_COUNT = 2

export interface VideoController {
  el: HTMLVideoElement
  play: (presentationKey: string) => Promise<MediaPlaybackResult>
  end: () => void
}

interface VideoEvents {
  volume: number
  onVideoCastRef: (castId: number, controller: VideoController | null) => void
  onVideoCastEnded: (cast: MovieSpecialCast) => void
  onVideoCastCanPlaythrough: (
    castId: number,
    video: HTMLVideoElement | null
  ) => void
  onVideoCastFramePresented: (castId: number, key: string) => void
}

export function movieTiming(cast: MovieSpecialCast) {
  const rate = clipFrameRates[cast.fileName]
  if (cast.startFrame > 0 || cast.endFrame >= 0 || cast.actionAtEnd < -1) {
    if (!rate)
      throw new Error(`Missing original frame rate for ${cast.fileName}`)
    return clipTiming(cast, rate)
  }
  return { start: 0, loopFrom: cast.looping ? 0 : undefined }
}

function VideoEl({
  cast: definition,
  mp4,
  webm,
  volume,
  onVideoCastRef,
  onVideoCastEnded,
  onVideoCastCanPlaythrough,
  onVideoCastFramePresented,
}: VideoEvents & { cast: MovieSpecialCast; mp4: string; webm: string }) {
  // The keyed cast is immutable. Hydration can provide an equivalent
  // object from a second copy of the map without changing the playback.
  const cast = useRef(definition).current
  const ref = useRef<HTMLVideoElement>(null)
  const { attempt, fail } = useMediaRetry()
  const events = useRef({ onVideoCastEnded, onVideoCastFramePresented })
  useLayoutEffect(() => {
    events.current = { onVideoCastEnded, onVideoCastFramePresented }
    if (ref.current) ref.current.volume = volume
  }, [volume, onVideoCastEnded, onVideoCastFramePresented, attempt])

  // One element per cast. Different casts sharing a URL can have different
  // clipping, destinations or loop instructions, even in the same scene.
  const id = cast.castId
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const timing = movieTiming(cast)
    let cancelWait: CancelVideoFrameWait | undefined
    let stopClip: (() => void) | undefined
    let presentation: string | undefined
    let disposed = false
    const playback = createMoviePlayback(el, timing.start, () => {
      if (!disposed && timing.loopFrom === undefined)
        events.current.onVideoCastEnded(cast)
    })

    const end = () => {
      cancelWait?.()
      cancelWait = undefined
      stopClip?.()
      stopClip = undefined
      presentation = undefined
      playback.end()
    }
    const controller: VideoController = {
      el,
      end,
      async play(key) {
        if (disposed) return 'failed'
        const present = () => {
          if (!disposed && key === presentation) {
            events.current.onVideoCastFramePresented(id, key)
          }
        }
        if (key !== presentation) {
          cancelWait?.()
          presentation = key
          cancelWait = waitForVideoFrames(
            el,
            MOVIE_PRESENTATION_FRAME_COUNT,
            present
          )
        }
        // Let the clip observer loop the movie. HTML loop suppresses ended,
        // which is the only final-frame signal for a one-frame animation.
        if (!stopClip) {
          stopClip = observeClip(el, timing, playback.complete)
        }
        const result = await playback.play(String(id), () => {})
        if (result === 'completed') present()
        if (result === 'failed' && !disposed && key === presentation) fail()
        return result
      },
    }
    onVideoCastRef(id, controller)
    if (el.readyState >= 3) onVideoCastCanPlaythrough(id, el)
    if (mediaSourceFailed(el)) fail()
    return () => {
      disposed = true
      end()
      onVideoCastRef(id, null)
      onVideoCastCanPlaythrough(id, null)
    }
  }, [cast, id, onVideoCastCanPlaythrough, onVideoCastRef, attempt, fail])

  return (
    <video
      key={attempt}
      ref={ref}
      hidden
      data-cast-id={id}
      preload="auto"
      crossOrigin="anonymous"
      muted={volume === 0}
      playsInline
      webkit-playsinline="webkit-playsinline"
      onCanPlayThrough={(event) =>
        onVideoCastCanPlaythrough(id, event.currentTarget)
      }
      onError={(event) => {
        if (event.target === event.currentTarget) fail()
      }}
    >
      <source src={mp4} type="video/mp4" />
      <source src={webm} type="video/webm" onError={fail} />
    </video>
  )
}

export default function Videos({
  movieSpecialCasts,
  ...events
}: VideoEvents & {
  movieSpecialCasts: MovieSpecialCast[]
}) {
  const hdEnabled = useHDAssetsEnabled()
  return (
    <React.Fragment>
      {movieSpecialCasts.map((cast) => {
        const mp4 = getAssetUrl(cast.fileName, 'mp4', hdEnabled)
        const webm = getAssetUrl(cast.fileName, 'webm', hdEnabled)
        return (
          <VideoEl
            key={`${cast.castId}:${mp4}`}
            cast={cast}
            mp4={mp4}
            webm={webm}
            {...events}
          />
        )
      })}
    </React.Fragment>
  )
}
