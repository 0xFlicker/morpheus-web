import { mediaTransition } from '../../scene/mediaTransition'
import React, {
  useMemo,
  useEffect,
  PointerEvent,
  useCallback,
  useState,
  useRef,
} from 'react'
import type { Gamestates } from 'morpheus/gamestate/isActive'
import Canvas from './Canvas'
import Videos, { type VideoController } from './Videos'
import Images from './Images'
import useRenderables, {
  activeFlatCasts,
  flatLayers,
  type FlatCast,
} from '../hooks/useRenderables'
import useCastMedia from '../hooks/useCastMedia'
import type { Scene, MovieCast, MovieSpecialCast } from '../types'
import type { SceneTransitionRequest } from 'morpheus/scene/types'
import { uniqBy } from 'lodash'
import { isMovieSpecialCast } from '../matchers'
import { Subject } from 'rxjs'
import type { Observable } from 'rxjs'
import type { MediaPlaybackResult } from './mediaPlayback'
import type { ScenePresentationRequest } from '../presentation'

function isVideo(cast: FlatCast): cast is MovieSpecialCast {
  return isMovieSpecialCast(cast) && !cast.image
}

interface SpecialProps {
  onPointerUp?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerDown?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerCancel?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerLeave?: (e: PointerEvent<HTMLCanvasElement>) => void
  stageScenes: Scene[]
  pendingScenes?: Scene[]
  setDoneObserver: (o: null | Observable<MovieCast>) => void
  cursor: { top: number; left: number; image: HTMLImageElement | undefined }
  enteringScene?: Scene
  exitingScene?: Scene
  gamestates: Gamestates
  volume: number
  top: number
  left: number
  width: number
  height: number
  onTransition?: (transition: SceneTransitionRequest) => void
  onSceneAssetsReady?: (sceneId: number) => void
  presentation?: ScenePresentationRequest
  onScenePresented?: (presentation: ScenePresentationRequest) => void
}

const Special = ({
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  setDoneObserver,
  cursor,
  width,
  volume,
  height,
  top,
  left,
  gamestates,
  enteringScene,
  exitingScene,
  stageScenes,
  pendingScenes = [],
  onTransition,
  onSceneAssetsReady,
  presentation,
  onScenePresented,
}: SpecialProps) => {
  const [images, registerImage] = useCastMedia<HTMLImageElement>()
  const [videos, registerVideo] = useCastMedia<VideoController>()
  const [buffered, registerBuffered] = useCastMedia<HTMLVideoElement>()
  const [presentedVideoFrames, setPresentedVideoFrames] = useState<{
    key: string
    castIds: Set<number>
  }>({ key: '', castIds: new Set() })
  const [blockedVideoControllers, setBlockedVideoControllers] = useState<
    VideoController[]
  >([])
  const activeVideoControllersRef = useRef<Set<VideoController>>(new Set())
  const videoPlaybackAttemptRef = useRef(new WeakMap<VideoController, number>())
  const retryingVideoControllersRef = useRef(new WeakSet<VideoController>())

  const events = useMemo(() => new Subject<MovieCast>(), [])
  useEffect(() => {
    setDoneObserver(events.asObservable())
    return () => setDoneObserver(null)
  }, [events, setDoneObserver])

  const scene = stageScenes[0]
  const active = useMemo(
    () => (scene ? activeFlatCasts(scene, gamestates) : []),
    [scene, gamestates]
  )
  const layers = useMemo(
    () => flatLayers(stageScenes, gamestates),
    [stageScenes, gamestates]
  )
  const pending = useMemo(
    () =>
      pendingScenes.map((scene) => ({
        sceneId: scene.sceneId,
        casts: activeFlatCasts(scene, gamestates),
      })),
    [pendingScenes, gamestates]
  )
  const toLoad = useMemo(
    () =>
      uniqBy(
        [
          ...layers,
          ...pending.flatMap(({ casts }) => casts),
          ...[enteringScene, exitingScene].flatMap((other) =>
            other ? activeFlatCasts(other, gamestates) : []
          ),
        ],
        (cast) => cast.castId
      ),
    [layers, pending, enteringScene, exitingScene, gamestates]
  )
  const renderables = useRenderables({
    layers,
    gamestates,
    width,
    height,
    images,
    videos,
    cursor,
    sceneId: scene?.sceneId,
  })

  useEffect(() => {
    for (const cast of active) {
      if (images.has(cast.castId)) events.next(cast)
    }
  }, [active, events, images])

  const onVideoCastEnded = useCallback(
    (cast: MovieSpecialCast) => {
      if (!scene || !active.some((entry) => entry.castId === cast.castId))
        return
      events.next(cast)
      const next = mediaTransition(cast, scene.sceneId)
      if (next) onTransition?.(next)
    },
    [active, events, onTransition, scene]
  )

  const ready = useCallback(
    (cast: FlatCast) =>
      isVideo(cast)
        ? buffered.has(cast.castId) && videos.has(cast.castId)
        : images.has(cast.castId),
    [buffered, images, videos]
  )

  useEffect(() => {
    for (const { sceneId, casts } of pending) {
      if (casts.every(ready)) onSceneAssetsReady?.(sceneId)
    }
  }, [pending, onSceneAssetsReady, ready])

  const activeVideoCasts = useMemo(() => active.filter(isVideo), [active])
  const activeVideoPresentationKey = `${presentation?.token ?? 'stable'}:${scene?.sceneId}:${activeVideoCasts
    .map((cast) => cast.castId)
    .join(',')}`
  const activeVideoPresentationRef = useRef(activeVideoPresentationKey)
  activeVideoPresentationRef.current = activeVideoPresentationKey
  const onVideoCastFramePresented = useCallback(
    (castId: number, key: string) => {
      if (key !== activeVideoPresentationRef.current) return
      setPresentedVideoFrames((current) => {
        if (current.key === key && current.castIds.has(castId)) return current
        const castIds = new Set(key === current.key ? current.castIds : [])
        castIds.add(castId)
        return { key, castIds }
      })
    },
    []
  )

  const updateVideoPlaybackState = useCallback(
    (controller: VideoController, result: MediaPlaybackResult) => {
      setBlockedVideoControllers((current) => {
        const controllerIndex = current.indexOf(controller)
        const shouldBlock =
          result === 'blocked' &&
          activeVideoControllersRef.current.has(controller)

        if (shouldBlock) {
          return controllerIndex === -1 ? [...current, controller] : current
        }
        return controllerIndex === -1
          ? current
          : current.filter(
              (blockedController) => blockedController !== controller
            )
      })
    },
    []
  )

  const attemptVideoPlayback = useCallback(
    async (controller: VideoController, presentationKey: string) => {
      const attempt = (videoPlaybackAttemptRef.current.get(controller) ?? 0) + 1
      videoPlaybackAttemptRef.current.set(controller, attempt)
      const result = await controller.play(presentationKey)

      if (videoPlaybackAttemptRef.current.get(controller) === attempt) {
        updateVideoPlaybackState(controller, result)
      }
    },
    [updateVideoPlaybackState]
  )

  useEffect(() => {
    const activeIds = new Set(activeVideoCasts.map((cast) => cast.castId))
    const activeVideoControllers = new Set<VideoController>()
    for (const [id, controller] of videos) {
      if (activeIds.has(id)) activeVideoControllers.add(controller)
      else if (activeVideoControllersRef.current.has(controller))
        controller.end()
    }
    activeVideoControllersRef.current = activeVideoControllers
    setBlockedVideoControllers((current) => {
      const activeBlockedControllers = current.filter((controller) =>
        activeVideoControllers.has(controller)
      )
      return activeBlockedControllers.length === current.length
        ? current
        : activeBlockedControllers
    })

    for (const controller of activeVideoControllers) {
      if (retryingVideoControllersRef.current.has(controller)) {
        continue
      }
      void attemptVideoPlayback(controller, activeVideoPresentationKey)
    }
  }, [
    activeVideoPresentationKey,
    videos,
    activeVideoCasts,
    attemptVideoPlayback,
  ])

  const retryBlockedVideoPlayback = useCallback(() => {
    for (const controller of blockedVideoControllers) {
      if (
        !activeVideoControllersRef.current.has(controller) ||
        retryingVideoControllersRef.current.has(controller)
      ) {
        continue
      }
      retryingVideoControllersRef.current.add(controller)
      void attemptVideoPlayback(
        controller,
        activeVideoPresentationRef.current
      ).finally(() => {
        retryingVideoControllersRef.current.delete(controller)
      })
    }
  }, [attemptVideoPlayback, blockedVideoControllers])

  const activeVisualAssetsReady = active.every(
    (cast) =>
      ready(cast) &&
      (!isVideo(cast) ||
        (presentedVideoFrames.key === activeVideoPresentationKey &&
          presentedVideoFrames.castIds.has(cast.castId)))
  )
  // Leaving the existing 2D canvas untouched retains the complete outgoing
  // composition during a state-driven replacement. A retained video can
  // continue drawing once its first presentation has been observed.
  const canDraw =
    layers.every(ready) &&
    activeVideoCasts.every((cast) =>
      presentedVideoFrames.castIds.has(cast.castId)
    )
  const activePresentation =
    presentation &&
    stageScenes[0]?.sceneId === presentation.sceneId &&
    activeVisualAssetsReady
      ? presentation
      : undefined
  const handleFramePresented = useCallback(
    (token: number) => {
      if (activePresentation?.token === token) {
        onScenePresented?.(activePresentation)
      }
    },
    [activePresentation, onScenePresented]
  )

  return (
    <React.Fragment>
      <Canvas
        width={width}
        height={height}
        top={top}
        left={left}
        renderables={canDraw ? renderables : []}
        presentationKey={activePresentation?.token}
        onPresented={handleFramePresented}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
      />
      <Videos
        movieSpecialCasts={toLoad.filter(isVideo)}
        volume={volume}
        onVideoCastEnded={onVideoCastEnded}
        onVideoCastCanPlaythrough={registerBuffered}
        onVideoCastFramePresented={onVideoCastFramePresented}
        onVideoCastRef={registerVideo}
      />
      <Images
        movieSpecialCasts={toLoad.filter((cast) => !isVideo(cast))}
        onImageCastLoad={registerImage}
      />
      {blockedVideoControllers.length > 0 && (
        <button
          type="button"
          aria-label="Begin movie playback"
          onClick={retryBlockedVideoPlayback}
          style={{
            position: 'absolute',
            top: `${top}px`,
            left: `${left}px`,
            // A user gesture may be needed to produce the first frame.
            // Keep the prompt above the cover until playback is allowed.
            zIndex: 13,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: `${width}px`,
            height: `${height}px`,
            padding: 0,
            border: 0,
            color: '#f5f0df',
            background: 'rgba(0, 0, 0, 0.58)',
            cursor: 'pointer',
          }}
        >
          <span
            style={{
              padding: '18px 28px',
              border: '1px solid rgba(245, 240, 223, 0.72)',
              borderRadius: '999px',
              background: 'rgba(10, 13, 16, 0.88)',
              fontFamily: 'Georgia, serif',
              fontSize: '24px',
              letterSpacing: '0.03em',
              boxShadow: '0 12px 36px rgba(0, 0, 0, 0.45)',
            }}
          >
            Click to begin
          </span>
        </button>
      )}
    </React.Fragment>
  )
}

export default Special
