import type { Hotspot } from 'morpheus/casts/types';
import { CURSOR_IDS } from 'morpheus/game/cursors';
import { normalizeAngle } from 'morpheus/scene/panoramaCoordinates';
import type { GamestatesAccessor } from '../store/slices/gamestateSlice';
import { isContinuousControl } from './continuousControls';
import {
  hotspotCenter,
  type HotspotContext,
  type Position,
} from './handleHotspotAction';
import { getActiveHotspots } from './hotspotEligibility';
import { coversStage, gesture, hotspotRectMatchesPosition } from './matchers';
import { newPointerInteraction, resolvePointerActions } from './pointerActions';

export type ClickContext = HotspotContext & {
  hotspots: Hotspot[];
  gamestates: GamestatesAccessor;
};

export function isDiscreteClick(hotspot: Hotspot) {
  return gesture.isMouseClick(hotspot) && !isContinuousControl(hotspot);
}

export function clickAt(context: ClickContext, position: Position) {
  return resolvePointerActions({
    ...context,
    interaction: newPointerInteraction(),
    event: 'click',
    currentPosition: position,
    startingPosition: position,
  });
}

// An overlapping pass-through can change eligibility or trigger an Always
// transition. Preview the actual chain with private script counters so that
// merely looking for a button never changes a puzzle.
function reachable(context: ClickContext, target: Hotspot, position: Position) {
  if (!hotspotRectMatchesPosition(position)(target)) return false;
  const state = context.scripts?.state;
  const scripts = state && {
    state: { ...state, drumSequence: { ...state.drumSequence } },
    mouseIsDown: false,
  };
  const { activated, results } = clickAt({ ...context, scripts }, position);
  const result = results[activated.indexOf(target)];
  return (
    !!result &&
    (!!result.sceneTransition ||
      !!result.gameCommand ||
      !!result.playFrame ||
      result.gamestateUpdates.length > 0 ||
      target.defaultPass)
  );
}

function axis(
  defaults: number[],
  boundaries: number[],
  min: number,
  max: number,
  wraps = false,
) {
  const points = new Set<number>();
  function add(n: number) {
    const value = wraps ? normalizeAngle(n) : n;
    if (value >= min && value <= max) points.add(value);
  }
  defaults.forEach(add);
  for (const boundary of boundaries) {
    add(boundary - 1);
    add(boundary);
    add(boundary + 1);
  }
  return points;
}

export function getHotspotClickPosition(
  target: Hotspot,
  panorama = false,
): Position {
  const full = coversStage(target);
  return {
    top: full ? 200 : Math.trunc((target.rectTop + target.rectBottom) / 2),
    left:
      full || Math.abs(target.rectLeft - target.rectRight) >= 3600
        ? panorama
          ? 1800
          : 320
        : hotspotCenter(target),
  };
}

export function findClickPosition(context: ClickContext, target: Hotspot) {
  if (!isDiscreteClick(target)) return;
  // A point on either side of each earlier rectangle is sufficient even
  // for single-pixel gaps, inclusive edges and rectangles crossing north.
  const preceding = context.hotspots
    .slice(0, context.hotspots.indexOf(target))
    .filter(isDiscreteClick);
  const panorama = context.isPanoScene;
  const center = getHotspotClickPosition(target, panorama);
  const full = coversStage(target);
  const fullWidth =
    full || Math.abs(target.rectRight - target.rectLeft) >= 3600;
  const maxX = panorama ? 3599 : 640;
  const ys = axis(
    [
      center.top,
      full ? 0 : Math.min(target.rectTop, target.rectBottom),
      full ? 400 : Math.max(target.rectTop, target.rectBottom),
    ],
    preceding.flatMap((h) => [h.rectTop, h.rectBottom]),
    panorama ? -250 : 0,
    panorama ? 250 : 400,
  );
  const xs = axis(
    [
      center.left,
      fullWidth ? 0 : target.rectLeft,
      fullWidth ? maxX : target.rectRight,
    ],
    preceding.flatMap((h) => [h.rectLeft, h.rectRight]),
    0,
    maxX,
    panorama,
  );
  for (const top of ys) {
    for (const left of xs) {
      if (reachable(context, target, { left, top })) return { left, top };
    }
  }
}

export function goBackPosition(context: ClickContext, preferred?: Position) {
  const targets = getActiveHotspots(
    context.hotspots,
    context.gamestates,
  ).filter(
    (h) => isDiscreteClick(h) && h.cursorShapeWhenActive === CURSOR_IDS.GO_BACK,
  );
  if (
    preferred &&
    targets.some((h) => !h.defaultPass && reachable(context, h, preferred))
  ) {
    return preferred;
  }
  // A cursor-bearing setup action often precedes the actual navigation.
  for (const target of targets.reverse()) {
    const position = findClickPosition(context, target);
    if (position) return position;
  }
}
