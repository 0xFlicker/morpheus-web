import { normalizeAngle } from './panoramaCoordinates'

export function transitionAngleToPanoramaYaw(
  angleAtEnd: number
): number | undefined {
  return Number.isFinite(angleAtEnd) && angleAtEnd >= 0
    ? normalizeAngle(angleAtEnd)
    : undefined
}
