import { isActive } from 'morpheus/gamestate/isActive';
import type { Hotspot, Scene } from 'morpheus/casts/types';

import type {
  HotspotActionResult,
  HotspotContext,
  Position,
} from './handleHotspotAction';
import { clickAt, findClickPosition, isDiscreteClick } from './clickTargets';
export { getHotspotClickPosition } from './clickTargets';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import {
  summarizeHotspot,
  type ClickHotspotMatchedHotspot,
} from '@/lib/game-control-protocol';
import { getHotspotCandidates } from './hotspotEligibility';

export type HarnessClickAppliedResult = {
  outcome: 'applied';
  sceneId: number;
  castId: number;
  clickPosition: Position;
  matchedHotspot: ClickHotspotMatchedHotspot;
  actionResult: HotspotActionResult;
  actions: HotspotActionResult[];
};

export type HarnessClickRejectedResult = {
  outcome: 'no_matching_hotspot' | 'hotspot_inactive' | 'unsupported_gesture';
  sceneId: number;
  castId: number;
  matchedHotspot?: ClickHotspotMatchedHotspot;
  message: string;
};

export type HarnessClickResult =
  | HarnessClickAppliedResult
  | HarnessClickRejectedResult;

function matchesRequestedHotspot(params: {
  hotspot: Hotspot;
  requestHotspot: ClickHotspotMatchedHotspot;
}): boolean {
  const { hotspot, requestHotspot } = params;
  const summary = summarizeHotspot(hotspot);
  return (
    summary.castId === requestHotspot.castId &&
    summary.bounds.left === requestHotspot.bounds.left &&
    summary.bounds.right === requestHotspot.bounds.right &&
    summary.bounds.top === requestHotspot.bounds.top &&
    summary.bounds.bottom === requestHotspot.bounds.bottom &&
    summary.actionType === requestHotspot.actionType &&
    summary.gesture === requestHotspot.gesture &&
    summary.targetSceneId === requestHotspot.targetSceneId
  );
}

export function executeHarnessHotspotClick(
  params: HotspotContext & {
    scene: Scene;
    gamestates: GamestatesAccessor;
    hotspot: ClickHotspotMatchedHotspot;
  },
): HarnessClickResult {
  const { scene, hotspot: requestHotspot, gamestates } = params;
  const { castId } = requestHotspot;
  const hotspots = getHotspotCandidates(scene);
  const matches = hotspots.filter((hotspot) =>
    matchesRequestedHotspot({ hotspot, requestHotspot }),
  );
  const common = { sceneId: scene.sceneId, castId };
  if (!matches.length) {
    return {
      ...common,
      outcome: 'no_matching_hotspot',
      message: `No exact hotspot match for castId ${castId} exists in active scene ${scene.sceneId}.`,
    };
  }
  const matchedHotspot = summarizeHotspot(matches[0]);
  if (!isDiscreteClick(matches[0])) {
    return {
      ...common,
      matchedHotspot,
      outcome: 'unsupported_gesture',
      message: 'Harness clicks require a discrete MouseClick hotspot.',
    };
  }

  const context = { ...params, hotspots };
  for (const cast of matches) {
    if (!isActive({ cast, gamestates })) continue;
    const clickPosition = findClickPosition(context, cast);
    if (!clickPosition) continue;
    const { results: actions } = clickAt(context, clickPosition);
    return {
      ...common,
      matchedHotspot,
      outcome: 'applied',
      clickPosition,
      actions,
      actionResult: {
        ...actions[actions.length - 1],
        gamestateUpdates: actions.flatMap((action) => action.gamestateUpdates),
      },
    };
  }
  return {
    ...common,
    matchedHotspot,
    outcome: 'hotspot_inactive',
    message: `Hotspot ${castId} is inactive or unreachable in scene ${scene.sceneId}.`,
  };
}
