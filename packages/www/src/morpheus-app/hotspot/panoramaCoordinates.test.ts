import { describe, expect, it } from 'vitest';

import {
  authoredPanoramaAngleToRendererYaw,
  authoredPosition,
  dragPanorama,
  edgePanVelocity,
  panoramaSweep,
  rendererYawToAuthoredPanoramaAngle,
} from 'morpheus/scene/panoramaCoordinates';

describe('panorama coordinate conversion', () => {
  it('converts the renderer 128-pixel overflow into one 150-unit authored frame', () => {
    expect(authoredPanoramaAngleToRendererYaw(150)).toBe(0);
    expect(rendererYawToAuthoredPanoramaAngle(0)).toBe(150);
  });

  it('round-trips authored angles through the renderer overflow', () => {
    expect(authoredPanoramaAngleToRendererYaw(3428)).toBe(3278);
    expect(rendererYawToAuthoredPanoramaAngle(3278)).toBe(3428);
  });

  it('maps the viewport to the authored 640 by 400 hit area, including its edges', () => {
    const view = { yaw3600: 3428, pitch: 0 };
    expect(authoredPosition({ x: 0.5, y: 0.5 }, view)).toEqual({
      top: 0,
      left: 3428,
    });
    expect(authoredPosition({ x: 0, y: 0 }, view)).toEqual({
      top: -200,
      left: 3108,
    });
    expect(authoredPosition({ x: 1, y: 1 }, view)).toEqual({
      top: 200,
      left: 148,
    });
    expect(
      authoredPosition({ x: 0.5, y: 0.5 }, { yaw3600: 1500, pitch: -20 }),
    ).toEqual({ top: -20, left: 1500 });
    expect(authoredPosition({ x: -0.1, y: 1.2 })).toEqual({
      top: 400,
      left: 0,
    });
  });

  it('tracks the grabbed projection and clamps pitch like PanoramaMath', () => {
    expect(
      dragPanorama(
        { yaw3600: 1500, pitch: 0 },
        { x: 0.25, y: 0.45 },
        { x: 0.75, y: 0.5 },
      ),
    ).toEqual({ yaw3600: 1136, pitch: -20 });
    expect(
      dragPanorama({ yaw3600: 10, pitch: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }),
    ).toEqual({ yaw3600: 2943, pitch: -50 });
  });

  it('pans toward the held edge and accelerates outside the stage', () => {
    expect([0, 0.1, 0.5, 0.9, 1, 1.2].map(edgePanVelocity)).toEqual([
      1200, 0, 0, 0, -1200, -2400,
    ]);
  });

  it('sweeps across the seam by the shortest path and centers the pitch', () => {
    const sweep = panoramaSweep(
      { yaw3600: 3500, pitch: 40 },
      { yaw3600: 100, pitch: 0 },
    );
    expect(sweep.at(sweep.duration / 2)).toEqual({ yaw3600: 50, pitch: 10 });
    expect(sweep.at(sweep.duration)).toEqual({ yaw3600: 100, pitch: 0 });
  });
});
