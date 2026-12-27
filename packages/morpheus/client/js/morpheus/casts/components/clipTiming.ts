export interface ClipTiming {
  start: number
  end?: number
  loopFrom?: number
}

export function clipTiming(
  cast: {
    startFrame?: number
    endFrame?: number
    actionAtEnd?: number
    looping?: boolean
  },
  framesPerSecond: number
): ClipTiming {
  const rate = Math.max(1, Math.round(framesPerSecond))
  const first = Math.max(0, cast.startFrame ?? 0)
  const start = first / rate
  const last = cast.endFrame ?? -1
  const action = cast.actionAtEnd ?? 0
  return {
    start,
    end: last >= first ? (last + 1) / rate : undefined,
    loopFrom: cast.looping ? start : action < -1 ? -action / rate : undefined,
  }
}

// HTMLMediaElement's timeupdate can be less frequent than an entire drum
// sample. Schedule against the media clock and reschedule after stalls/seeks.
export function observeClip(
  media: EventTarget &
    Pick<
      HTMLMediaElement,
      | 'currentTime'
      | 'duration'
      | 'playbackRate'
      | 'paused'
      | 'seeking'
      | 'play'
      | 'pause'
    >,
  timing: ClipTiming,
  onComplete: () => void
) {
  let timeout: ReturnType<typeof setTimeout> | undefined
  let end = timing.end
  let completed = false
  function clear() {
    clearTimeout(timeout)
  }
  function finish() {
    clear()
    if (completed) return
    if (timing.loopFrom !== undefined && timing.loopFrom < media.duration) {
      if (timing.loopFrom !== timing.start) end = undefined
      media.currentTime = timing.loopFrom
      void media.play().catch((error: Error) => {
        if (error.name !== 'AbortError')
          console.error('Unable to resume a looping clip', error)
      })
      return
    }
    completed = true
    media.pause()
    onComplete()
  }
  function schedule() {
    clear()
    if (completed || end === undefined || media.paused || media.seeking) return
    const remaining = (end - media.currentTime) / media.playbackRate
    if (remaining <= 0) finish()
    else timeout = setTimeout(schedule, Math.max(8, remaining * 1000))
  }

  media.addEventListener('ended', finish)
  media.addEventListener('playing', schedule)
  media.addEventListener('seeked', schedule)
  media.addEventListener('ratechange', schedule)
  media.addEventListener('pause', clear)
  if (media.currentTime !== timing.start) media.currentTime = timing.start
  schedule()
  return () => {
    clear()
    media.removeEventListener('ended', finish)
    media.removeEventListener('playing', schedule)
    media.removeEventListener('seeked', schedule)
    media.removeEventListener('ratechange', schedule)
    media.removeEventListener('pause', clear)
  }
}
