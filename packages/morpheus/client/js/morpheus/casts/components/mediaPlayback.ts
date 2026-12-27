export interface PlayableMedia {
  play: () => Promise<void>
}

export type MediaPlaybackResult =
  | 'started'
  | 'blocked'
  | 'failed'
  | 'completed'
  | 'cancelled'

type PlaybackErrorReporter = (message: string, error: unknown) => void

const defaultErrorReporter: PlaybackErrorReporter = (message, error) => {
  console.error(message, error)
}

export async function startMediaPlayback(
  media: PlayableMedia,
  reportError: PlaybackErrorReporter = defaultErrorReporter,
  signal?: AbortSignal
): Promise<MediaPlaybackResult> {
  try {
    await media.play()
    return signal?.aborted ? 'cancelled' : 'started'
  } catch (error: unknown) {
    if (
      signal?.aborted &&
      error instanceof Error &&
      error.name === 'AbortError'
    ) {
      return 'cancelled'
    }
    if (error instanceof Error && error.name === 'NotAllowedError') {
      return 'blocked'
    }

    reportError('Video play failed:', error)
    return 'failed'
  }
}

// A server-rendered media tag may have exhausted every <source> before
// React attaches error listeners. Chromium can leave play() pending forever
// in this case without setting media.error.
export function mediaSourceFailed(
  media: Pick<
    HTMLMediaElement,
    'error' | 'currentSrc' | 'networkState' | 'NETWORK_NO_SOURCE'
  >
) {
  return (
    !!media.error ||
    (!!media.currentSrc && media.networkState === media.NETWORK_NO_SOURCE)
  )
}
