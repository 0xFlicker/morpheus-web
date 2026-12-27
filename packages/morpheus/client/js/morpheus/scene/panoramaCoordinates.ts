import { DST_RATIO, PANO_SCROLL_OVERFLOW } from 'morpheus/constants'

const FOCAL_LENGTH = 486
const UNITS_PER_RADIAN = 1800 / Math.PI
const OVERFLOW_ANGLE = PANO_SCROLL_OVERFLOW * DST_RATIO

export type PanoramaView = { yaw3600: number; pitch: number }
export type NormalizedPoint = { x: number; y: number }

export function normalizeAngle(value: number): number {
  return ((value % 3600) + 3600) % 3600
}

// Only the texture chunk uses the renderer's origin. Saves, transitions,
// pointer logic and the camera all use authored centerline angles.
export function authoredPanoramaAngleToRendererYaw(angle: number): number {
  return normalizeAngle(angle - OVERFLOW_ANGLE)
}

export function rendererYawToAuthoredPanoramaAngle(yaw: number): number {
  return normalizeAngle(yaw + OVERFLOW_ANGLE)
}

const clamp = (value: number) => Math.max(0, Math.min(1, value))
const round = (value: number) => Math.sign(value) * Math.round(Math.abs(value))
const stageX = (x: number) => (clamp(x) - 0.5) * 640
const stageY = (y: number) => (clamp(y) - 0.5) * 400
const ray = (x: number) =>
  Math.atan2(stageX(x), FOCAL_LENGTH) * UNITS_PER_RADIAN

export function authoredPosition(point: NormalizedPoint, view?: PanoramaView) {
  if (!view) {
    return {
      left: Math.round(clamp(point.x) * 640),
      top: Math.round(clamp(point.y) * 400),
    }
  }
  return {
    left: normalizeAngle(round(view.yaw3600) + round(stageX(point.x))),
    top: round(view.pitch) + round(stageY(point.y)),
  }
}

export function clampPitch(pitch: number) {
  return Math.max(-50, Math.min(50, pitch))
}

// CPanoCast projects each of 24 perspective frames separately. The scale of
// the grabbed row must follow the same frame boundaries as the shader.
function projectionScale(x: number, yaw: number) {
  const center = Math.floor((yaw + ray(x) + 75) / 150) * 150
  const theta = (center - yaw) / UNITS_PER_RADIAN
  return (
    FOCAL_LENGTH /
    (FOCAL_LENGTH * Math.cos(theta) + stageX(x) * Math.sin(theta))
  )
}

export function dragPanorama(
  view: PanoramaView,
  from: NormalizedPoint,
  to: NormalizedPoint,
  edgeOffset = 0
): PanoramaView {
  const yaw = normalizeAngle(round(view.yaw3600 + ray(from.x) - ray(to.x)))
  const sourceY =
    (stageY(from.y) + clampPitch(view.pitch)) *
    projectionScale(from.x, view.yaw3600)
  return {
    yaw3600: normalizeAngle(round(yaw + edgeOffset)),
    pitch: clampPitch(
      round(sourceY / projectionScale(to.x, yaw) - stageY(to.y))
    ),
  }
}

export function edgePanVelocity(x: number): number {
  if (!Number.isFinite(x)) return 0
  const edge = Math.min(x, 1 - x)
  if (x >= 0.1 && x <= 0.9) return 0
  const speed = 1200 * Math.min(2, 1 - edge / 0.1)
  return x < 0.5 ? speed : -speed
}

export function panoramaSweep(from: PanoramaView, to: PanoramaView) {
  const delta = normalizeAngle(to.yaw3600 - from.yaw3600 + 1800) - 1800
  const duration = Math.max(
    150,
    Math.sqrt((Math.abs(delta) * Math.PI) / 1800) * 1000
  )
  return {
    duration,
    at(elapsed: number): PanoramaView {
      const t = clamp(elapsed / duration)
      const eased = t * (2 - t)
      return {
        yaw3600: normalizeAngle(round(from.yaw3600 + delta * eased)),
        pitch: round(from.pitch + (to.pitch - from.pitch) * eased),
      }
    },
  }
}
