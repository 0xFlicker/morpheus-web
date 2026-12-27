import { DST_HEIGHT, DST_WIDTH, PANO_CANVAS_WIDTH } from 'morpheus/constants'
import { Gamestates, isCastActive } from 'morpheus/gamestate/isActive'
import { isControlledMovieCast } from './matchers'
import type { ControlledMovieCast, PanoAnim, SceneCasts } from './types'

const PANO_FRAME_WIDTH = 128

export interface PanoAnimationPlacement {
  destinationX: number
  destinationY: number
  width: number
  height: number
}

interface PanoAnimationPlacementOptions {
  cast: PanoAnim | ControlledMovieCast
  offsetX: number
  width?: number
  height?: number
}

interface PanoAnimationFrameMedia {
  currentTime: number
  readyState: number
  videoHeight: number
  videoWidth: number
}

interface PanoAnimationFrameLayer {
  cast: PanoAnim
  media: PanoAnimationFrameMedia
}

function isPanoAnimation(cast: SceneCasts): cast is PanoAnim {
  return cast.__t === 'PanoAnim'
}

export function getActivePanoAnimations(
  casts: readonly SceneCasts[],
  gamestates: Gamestates
): PanoAnim[] {
  const seenCastIds = new Set<number>()
  return casts.filter((cast): cast is PanoAnim => {
    if (
      !isPanoAnimation(cast) ||
      seenCastIds.has(cast.castId) ||
      !isCastActive({ cast, gamestates })
    ) {
      return false
    }
    seenCastIds.add(cast.castId)
    return true
  })
}

export function getActivePanoControls(
  casts: readonly SceneCasts[],
  gamestates: Gamestates
): ControlledMovieCast[] {
  return casts.filter(
    (cast): cast is ControlledMovieCast =>
      isControlledMovieCast(cast) &&
      !cast.audioOnly &&
      isCastActive({ cast, gamestates })
  )
}

export function getPanoAnimationPlacements({
  cast,
  offsetX,
  width = cast.width,
  height = cast.height,
}: PanoAnimationPlacementOptions): PanoAnimationPlacement[] {
  if (!(width > 0) || !(height > 0)) {
    return []
  }

  // Controlled placements are expressed as angles. Animations already
  // specify a packed frame and an offset inside that frame.
  const controlled = isControlledMovieCast(cast)
  const sourceX = controlled
    ? Math.trunc(((cast.controlledLocation.x + 375) * PANO_FRAME_WIDTH) / 150) %
      PANO_CANVAS_WIDTH
    : cast.frame * PANO_FRAME_WIDTH + cast.location.x
  const destinationY = controlled ? cast.controlledLocation.y : cast.location.y
  if (destinationY >= DST_HEIGHT || destinationY + height <= 0) {
    return []
  }

  const placements: PanoAnimationPlacement[] = []
  for (const wrapOffset of [-PANO_CANVAS_WIDTH, 0, PANO_CANVAS_WIDTH]) {
    const destinationX = sourceX - offsetX + wrapOffset
    if (destinationX >= DST_WIDTH || destinationX + width <= 0) {
      continue
    }
    placements.push({
      destinationX,
      destinationY,
      width,
      height,
    })
  }

  return placements
}

export function getPanoAnimationFrameSignature(
  layers: readonly PanoAnimationFrameLayer[]
): string {
  return layers
    .map(
      ({ cast, media }) =>
        `${cast.castId}:${media.readyState}:${media.currentTime}:${media.videoWidth}x${media.videoHeight}`
    )
    .join('|')
}

/** Sample the full decoded frame while preserving authored panorama coordinates. */
export function drawPanoAnimationFrame(
  context: Pick<CanvasRenderingContext2D, 'drawImage'>,
  media: HTMLVideoElement,
  cast: PanoAnim,
  offsetX: number
): void {
  for (const placement of getPanoAnimationPlacements({
    cast,
    offsetX,
    width: cast.width > 0 ? cast.width : media.videoWidth,
    height: cast.height > 0 ? cast.height : media.videoHeight,
  })) {
    context.drawImage(
      media,
      0,
      0,
      media.videoWidth,
      media.videoHeight,
      placement.destinationX,
      placement.destinationY,
      placement.width,
      placement.height
    )
  }
}
