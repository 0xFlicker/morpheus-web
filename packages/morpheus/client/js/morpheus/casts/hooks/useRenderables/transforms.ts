import { getHDAtlasLayout } from 'service/hd-spatial-assets'
import type { Gamestates } from 'morpheus/gamestate/isActive'
import type { Renderable } from 'morpheus/casts/components/Canvas'
import type { DrawSource, Rect } from './types'
import type { MovieCast, ControlledMovieCast } from 'morpheus/casts/types'
import {
  calculateControlledFrameIndex,
  type ControlledMoviePlaybackController,
} from './controlledMovieFrame'

export { calculateControlledFrameIndex } from './controlledMovieFrame'

function getDrawSourceDimensions(img: DrawSource): {
  width: number
  height: number
} {
  if (img instanceof HTMLVideoElement) {
    return { width: img.videoWidth, height: img.videoHeight }
  }
  if (img instanceof HTMLImageElement) {
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
    }
  }
  // HTMLCanvasElement
  return { width: img.width, height: img.height }
}

interface FrameSourceRect {
  x: number
  y: number
  width: number
  height: number
}

interface FrameLayout {
  frameWidth: number
  frameHeight: number
  cols: number
  rows: number
  frameCount: number
}

const frameLayoutCache = new WeakMap<DrawSource, FrameLayout>()

// Use whole-pixel cells, as in SpriteSheetLayout. Rounding a near multiple
// to a 352x288 grid can accidentally select the neighbouring puzzle frame.
export function detectFrameDimensions(
  imgWidth: number,
  imgHeight: number,
  castFrameWidth: number,
  castFrameHeight: number
): Omit<FrameLayout, 'frameCount'> {
  if (imgWidth % 352 === 0 && imgHeight % 288 === 0) {
    return {
      frameWidth: 352,
      frameHeight: 288,
      cols: Math.max(1, imgWidth / 352),
      rows: Math.max(1, imgHeight / 288),
    }
  }
  const width = Math.max(1, castFrameWidth)
  const height = Math.max(1, castFrameHeight)
  const singleRow = Math.abs(imgHeight - height) <= 2
  const columns = imgWidth / width
  const cols = Math.max(
    1,
    singleRow ? Math.round(columns) : Math.floor(columns)
  )
  const rows = singleRow ? 1 : Math.max(1, Math.round(imgHeight / height))
  return {
    frameWidth: Math.max(1, Math.floor(imgWidth / cols)),
    frameHeight: Math.max(1, Math.floor(imgHeight / rows)),
    cols,
    rows,
  }
}

export function countOccupiedAtlasFrames(
  pixels: Uint8ClampedArray,
  totalFrames: number
): number {
  for (let frame = totalFrames - 1; frame >= 0; frame -= 1) {
    if (pixels[frame * 4 + 3] !== 0) {
      return frame + 1
    }
  }
  return totalFrames
}

function detectAtlasFrameCount({
  img,
  imgWidth,
  imgHeight,
  cols,
  rows,
}: {
  img: DrawSource
  imgWidth: number
  imgHeight: number
  cols: number
  rows: number
}): number {
  const totalFrames = cols * rows
  if (typeof document === 'undefined') {
    return totalFrames
  }

  try {
    const canvas = document.createElement('canvas')
    canvas.width = cols
    canvas.height = rows
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) {
      return totalFrames
    }

    context.imageSmoothingQuality = 'high'
    context.drawImage(img, 0, 0, imgWidth, imgHeight, 0, 0, cols, rows)
    return countOccupiedAtlasFrames(
      context.getImageData(0, 0, cols, rows).data,
      totalFrames
    )
  } catch (error) {
    console.warn('Unable to inspect controlled-movie atlas padding', error)
    return totalFrames
  }
}

function getFrameLayout(
  img: DrawSource,
  castFrameWidth: number,
  castFrameHeight: number
): FrameLayout {
  const cached = frameLayoutCache.get(img)
  if (cached) {
    return cached
  }

  const { width: imgWidth, height: imgHeight } = getDrawSourceDimensions(img)
  if (img instanceof HTMLImageElement) {
    const hdLayout = getHDAtlasLayout(img.src, imgWidth, imgHeight)
    if (hdLayout) {
      frameLayoutCache.set(img, hdLayout)
      return hdLayout
    }
  }
  const dimensions = detectFrameDimensions(
    imgWidth,
    imgHeight,
    castFrameWidth,
    castFrameHeight
  )
  const layout = {
    ...dimensions,
    frameCount: detectAtlasFrameCount({
      img,
      imgWidth: dimensions.frameWidth * dimensions.cols,
      imgHeight: dimensions.frameHeight * dimensions.rows,
      cols: dimensions.cols,
      rows: dimensions.rows,
    }),
  }
  frameLayoutCache.set(img, layout)
  return layout
}

function calculateFrameSourceRect(
  frameIndex: number,
  layout: FrameLayout
): FrameSourceRect {
  // Find frame position in grid
  const col = frameIndex % layout.cols
  const row = Math.floor(frameIndex / layout.cols)

  return {
    x: col * layout.frameWidth,
    y: row * layout.frameHeight,
    width: layout.frameWidth,
    height: layout.frameHeight,
  }
}

export function calculateControlledFrameOperation({
  cast,
  img,
  gamestates,
  rect,
  playback,
}: {
  cast: ControlledMovieCast
  img: DrawSource
  gamestates: Gamestates
  rect: Rect
  playback?: ControlledMoviePlaybackController
}): Renderable {
  const { controlledMovieCallbacks, width, height } = cast
  const [{ gameState: gameStateId, frames, direction }] =
    controlledMovieCallbacks

  const renderable: Renderable = (context: CanvasRenderingContext2D) => {
    // Read gamestate value at render time so it reflects current state
    const gs = gamestates.byId(gameStateId)
    const layout = getFrameLayout(img, width, height)
    const frameIdx = playback
      ? playback.frameFor({
          castId: cast.castId,
          value: gs.value,
          frames,
          direction,
          frameCount: layout.frameCount,
        })
      : calculateControlledFrameIndex({
          value: gs.value,
          frames,
          frameCount: layout.frameCount,
        })

    // Calculate source rectangle in sprite sheet grid (left-to-right, top-to-bottom)
    // This handles both single-row and grid layouts, including scaled sprite sheets
    const srcRect = calculateFrameSourceRect(frameIdx, layout)

    context.imageSmoothingQuality = 'high'
    context.drawImage(
      img,
      srcRect.x,
      srcRect.y,
      srcRect.width,
      srcRect.height,
      rect.x,
      rect.y,
      rect.sizeX,
      rect.sizeY
    )
  }
  renderable.description = () => {
    const gs = gamestates.byId(gameStateId)
    return `cast: ${cast.castId} src: ${cast.fileName} gamestateId: ${gameStateId} value: ${gs.value}`
  }
  return renderable
}

export function calculateImageOperation({
  cast,
  img,
  rect,
}: {
  cast: MovieCast
  img: DrawSource
  rect: Rect
}): Renderable {
  const renderable: Renderable = (ctx) => {
    if (img instanceof HTMLVideoElement && img.readyState < 2) return
    ctx.drawImage(img, rect.x, rect.y, rect.sizeX, rect.sizeY)
  }
  renderable.description = () => `cast: ${cast.castId} src: ${cast.fileName}`
  return renderable
}
