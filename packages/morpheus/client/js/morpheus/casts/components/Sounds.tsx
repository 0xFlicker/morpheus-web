import { mediaSourceFailed } from './mediaPlayback'
import { useMediaRetry } from '../hooks/useMediaRetry'
import React, { useRef, useEffect, useLayoutEffect } from 'react'
import { getAssetUrl } from 'service/gamedb'
import type { SupportedSoundCasts } from '../types'
import { isMovieSpecialCast } from '../matchers'
import { isLoopingAudioCast } from '../soundPolicy'
import { clipTiming, observeClip } from './clipTiming'

export type PlayFrame = (frame: number) => void

interface AudioProps {
  volume: number
  onAudioCastEnded: (cast: SupportedSoundCasts) => void
  onAudioCastRef: (castId: number, playFrame: PlayFrame | null) => void
}

function AudioEl({
  cast: definition,
  volume,
  onAudioCastRef,
  onAudioCastEnded,
}: AudioProps & { cast: SupportedSoundCasts }) {
  // The keyed cast is immutable. Hydration can provide an equivalent
  // object from a second copy of the map without changing the playback.
  const cast = useRef(definition).current
  const audioRef = useRef<HTMLAudioElement>(null)
  const ended = useRef(onAudioCastEnded)
  const looping = isLoopingAudioCast(cast)
  const { attempt, fail } = useMediaRetry()
  // Only a movie driving the next scene is required. A missing companion
  // sound must never strand the player in a playable visual scene.
  const required = isMovieSpecialCast(cast) && cast.actionAtEnd > 0
  useLayoutEffect(() => {
    ended.current = onAudioCastEnded
  }, [onAudioCastEnded])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) audio.volume = volume
  }, [volume, attempt])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return
    if (required && mediaSourceFailed(audio)) fail()
    let disposed = false
    let completed = false
    let request = 0
    const play = () => {
      const attempt = ++request
      audio.play().catch((error: Error) => {
        if (disposed || completed || request !== attempt) return
        if (error.name === 'NotAllowedError') {
          window.addEventListener('pointerdown', retry, { once: true })
          window.addEventListener('keydown', retry, { once: true })
        } else if (required) fail()
        else
          console.warn(
            'Companion sound could not be played',
            cast.castId,
            error
          )
      })
    }
    const removeRetry = () => {
      window.removeEventListener('pointerdown', retry)
      window.removeEventListener('keydown', retry)
    }
    function retry() {
      removeRetry()
      if (!disposed && !completed && audio?.paused) play()
    }
    const timing = clipTiming(isMovieSpecialCast(cast) ? cast : { looping }, 4)
    let stop = observeClip(audio, timing, () => {
      completed = true
      ended.current(cast)
    })
    onAudioCastRef(cast.castId, (frame) => {
      stop()
      completed = false
      stop = observeClip(
        audio,
        clipTiming({ startFrame: frame, endFrame: frame }, 4),
        () => {
          completed = true
        }
      )
      play()
    })
    play()
    return () => {
      disposed = true
      stop()
      removeRetry()
      audio.pause()
      onAudioCastRef(cast.castId, null)
    }
  }, [cast, looping, onAudioCastRef, attempt, required, fail])

  return (
    <audio
      key={attempt}
      ref={audioRef}
      onError={(event) => {
        if (required && event.target === event.currentTarget) fail()
      }}
      data-cast-id={cast.castId}
      crossOrigin="anonymous"
      loop={
        looping &&
        (!isMovieSpecialCast(cast) ||
          (cast.startFrame === 0 && cast.endFrame < 0))
      }
      muted={volume === 0}
    >
      <source src={getAssetUrl(`${cast.fileName}.mp3`)} type="audio/mpeg" />
      <source
        src={getAssetUrl(`${cast.fileName}.ogg`)}
        type="audio/ogg"
        onError={required ? fail : undefined}
      />
    </audio>
  )
}

export default function Sounds({
  soundCasts,
  ...props
}: AudioProps & { soundCasts: SupportedSoundCasts[] }) {
  return (
    <React.Fragment>
      {soundCasts.map((cast) => (
        <AudioEl key={cast.castId} cast={cast} {...props} />
      ))}
    </React.Fragment>
  )
}
