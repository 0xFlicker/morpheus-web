import { useMemo } from 'react'
import { isCastActive, type Gamestates } from 'morpheus/gamestate/isActive'
import { isControlledMovieCast, isVisualSpecialCast } from '../../matchers'
import { isFlatVisual } from '../../presentation'
import type { MovieSpecialCast, ControlledMovieCast, Scene } from '../../types'
import type { VideoController } from '../../components/Videos'
import type { Renderable } from '../../components/Canvas'
import {
  calculateControlledFrameOperation,
  calculateImageOperation,
} from './transforms'
import { createControlledMoviePlaybackController } from './controlledMovieFrame'

export type FlatCast = MovieSpecialCast | ControlledMovieCast

export function activeFlatCasts(
  scene: Scene,
  gamestates: Gamestates
): FlatCast[] {
  return scene.casts.filter(
    (cast): cast is FlatCast =>
      isVisualSpecialCast(cast) &&
      isFlatVisual(cast, scene) &&
      isCastActive({ cast, gamestates })
  )
}

// The scene stack is newest first. Composite the oldest background first,
// preserving authored layer order within each scene. A retained cast occurs
// only once, at the position specified by its newest owner.
export function flatLayers(scenes: Scene[], gamestates: Gamestates) {
  const seen = new Set<number>()
  return scenes
    .map((scene) =>
      activeFlatCasts(scene, gamestates).filter((cast) => {
        if (seen.has(cast.castId)) return false
        seen.add(cast.castId)
        return true
      })
    )
    .reverse()
    .flat()
}

export default function useRenderables({
  layers,
  gamestates,
  width,
  height,
  images,
  videos,
  cursor,
  sceneId,
}: {
  layers: FlatCast[]
  gamestates: Gamestates
  width: number
  height: number
  images: ReadonlyMap<number, HTMLImageElement>
  videos: ReadonlyMap<number, VideoController>
  cursor: { left: number; top: number; image?: HTMLImageElement }
  sceneId?: number
}) {
  const playback = useMemo(
    () => createControlledMoviePlaybackController(),
    [sceneId]
  )
  const renderables = useMemo(() => {
    const operations: Renderable[] = []
    for (const cast of layers) {
      const img = images.get(cast.castId) ?? videos.get(cast.castId)?.el
      if (!img) continue
      const scale = Math.max(cast.scale ?? 1, 1)
      const location = isControlledMovieCast(cast)
        ? cast.controlledLocation
        : cast.location
      const rect = {
        x: ((location?.x ?? 0) * scale * width) / 640,
        y: ((location?.y ?? 0) * scale * height) / 400,
        sizeX: ((cast.width ?? 640 / scale) * scale * width) / 640,
        sizeY: ((cast.height ?? 400 / scale) * scale * height) / 400,
      }
      operations.push(
        isControlledMovieCast(cast)
          ? calculateControlledFrameOperation({
              cast,
              img,
              rect,
              gamestates,
              playback,
            })
          : calculateImageOperation({ cast, img, rect })
      )
    }
    return operations
  }, [layers, gamestates, width, height, images, videos, playback])

  const { image, left, top } = cursor
  const drawCursor: Renderable = (context) => {
    if (image)
      context.drawImage(image, left - image.width / 2, top - image.height / 2)
  }
  return [...renderables, drawCursor]
}
