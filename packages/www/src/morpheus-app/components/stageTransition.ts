import type { Scene } from 'morpheus/casts/types';
import { isCastActive, type Gamestates } from '@soapbubble/morpheus-client';
import { isMovieSpecialCast } from 'morpheus/casts/matchers';
import { mediaTransition } from 'morpheus/scene/mediaTransition';
import {
  panoramaSweep,
  type PanoramaView,
} from 'morpheus/scene/panoramaCoordinates';
import { getHotspotCandidates } from '../hotspot/hotspotEligibility';
import { handleHotspotAction } from '../hotspot/handleHotspotAction';
import { resolveSceneExitHotspotActions } from '../hotspot/alwaysHotspots';

export function stillCompletion(scene: Scene, gamestates: Gamestates) {
  for (const cast of scene.casts) {
    if (
      !isMovieSpecialCast(cast) ||
      !cast.image ||
      cast.audioOnly ||
      !isCastActive({ cast, gamestates })
    )
      continue;
    const transition = mediaTransition(cast, scene.sceneId);
    if (transition) return transition;
  }
}

export function sceneExitUpdates(scene: Scene, gamestates: Gamestates) {
  const position = { top: 0, left: 0 };
  return resolveSceneExitHotspotActions({
    gamestates,
    hotspots: getHotspotCandidates(scene),
    execute: (hotspot, live) =>
      handleHotspotAction({
        hotspot,
        gamestates: live,
        isPanoScene: scene.sceneType === 1,
        startingPosition: position,
        currentPosition: position,
      }),
  }).flatMap((action) => action.gamestateUpdates);
}

export async function rotateBeforeTransition(
  from: PanoramaView,
  to: PanoramaView,
  current: () => boolean,
  rotate: (rotation: PanoramaView) => void,
) {
  const sweep = panoramaSweep(from, to);
  const start = performance.now();
  const frame = () =>
    new Promise<number>((resolve) => requestAnimationFrame(resolve));
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    while (current()) {
      const elapsed = (await frame()) - start;
      if (!current()) return;
      if (elapsed >= sweep.duration) break;
      rotate(sweep.at(elapsed));
    }
  }
  if (!current()) return;
  rotate(to);
  // Capture the final committed view, including the new panorama texture chunk.
  await frame();
  await frame();
}
