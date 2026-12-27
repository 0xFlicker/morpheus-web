import { describe, expect, it } from 'vitest'

import { transitionAngleToPanoramaYaw } from 'morpheus/scene/transitionAngle'

describe('transitionAngleToPanoramaYaw', () => {
  it('keeps the transition movie centerline in authored units', () => {
    expect(transitionAngleToPanoramaYaw(2400)).toBe(2400)
  })

  it('wraps an authored angle around a full rotation', () => {
    expect(transitionAngleToPanoramaYaw(3700)).toBe(100)
  })

  it('ignores transition angles without a destination heading', () => {
    expect(transitionAngleToPanoramaYaw(-1)).toBeUndefined()
    expect(transitionAngleToPanoramaYaw(Number.NaN)).toBeUndefined()
  })
})
