import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import {
  endsInteraction,
  resolveHotspotChain,
  resolveSceneEntryHotspotActions,
} from './alwaysHotspots';
import {
  handleHotspotAction,
  type HotspotContext,
  type HotspotActionResult,
  type Position,
} from './handleHotspotAction';
import {
  captureContinuousControls,
  isContinuousControl,
  updateCapturedContinuousControls,
  type ContinuousControlCapture,
} from './continuousControls';
import { getActiveHotspots } from './hotspotEligibility';
import { gesture, hotspotRectMatchesPosition } from './matchers';

export type PointerInteraction = {
  hovered: Set<Hotspot>;
  capture: ContinuousControlCapture | null;
};

export function newPointerInteraction(): PointerInteraction {
  return { hovered: new Set(), capture: null };
}

export function qualifiesAsClick(
  elapsedMs: number,
  distance: number,
  pointerType: string,
  isPano: boolean,
) {
  // Mouse click qualification on flat casts uses elapsed time and matching
  // endpoint rectangles. A panorama drag must never navigate on release.
  return (
    elapsedMs < 500 &&
    (isPano ? distance < 10 : pointerType === 'mouse' || distance < 80)
  );
}

export function resolvePointerActions(
  params: HotspotContext & {
    hotspots: Hotspot[];
    gamestates: GamestatesAccessor;
    interaction: PointerInteraction;
    currentPosition: Position;
    startingPosition: Position;
    event: 'down' | 'move' | 'up' | 'leave' | 'click';
    click?: boolean;
  },
) {
  const { hotspots, interaction, currentPosition, startingPosition, event } =
    params;
  const atPoint = hotspots.filter(hotspotRectMatchesPosition(currentPosition));
  const results: HotspotActionResult[] = [];
  const activated: Hotspot[] = [];
  let gamestates = params.gamestates;

  function apply(chain: ReturnType<typeof resolveHotspotChain>) {
    results.push(...chain.results);
    activated.push(...chain.activated);
    gamestates = chain.gamestates;
    return chain.ended;
  }

  function dispatch(candidates: Hotspot[], mode: 'hover' | 'input' = 'input') {
    return apply(
      resolveHotspotChain(
        {
          hotspots,
          gamestates,
          execute: (hotspot, live) =>
            handleHotspotAction({ ...params, hotspot, gamestates: live }),
        },
        candidates.filter((h) => !isContinuousControl(h)),
        mode,
      ),
    );
  }

  function process() {
    if (event !== 'click' && !interaction.capture) {
      const previous = interaction.hovered;
      const hits =
        event === 'leave' ? [] : getActiveHotspots(atPoint, gamestates);
      const next = new Set(hits);
      interaction.hovered = next;
      if (
        dispatch(
          hotspots.filter(
            (h) => gesture.isMouseLeave(h) && previous.has(h) && !next.has(h),
          ),
          'hover',
        )
      )
        return;
      if (
        dispatch(
          hits.filter((h) => gesture.isMouseEnter(h) && !previous.has(h)),
          'hover',
        )
      )
        return;
    }

    if (event === 'down') {
      interaction.capture = captureContinuousControls({
        hotspots,
        gamestates,
        position: currentPosition,
      });
      dispatch(atPoint.filter(gesture.isMouseDown));
      return;
    }

    if (interaction.capture && (event === 'move' || event === 'up')) {
      const capture = interaction.capture;
      if (event === 'up') interaction.capture = null;
      if (
        apply(
          updateCapturedContinuousControls({ ...params, capture, gamestates }),
        )
      )
        return;
    }

    // MouseUp is eligible at the release point alone. Only a click requires
    // the same target to contain both ends of the gesture.
    if (event === 'up' && dispatch(atPoint.filter(gesture.isMouseUp))) return;
    if (event === 'click' || (event === 'up' && params.click)) {
      dispatch(
        atPoint
          .filter(gesture.isMouseClick)
          .filter(hotspotRectMatchesPosition(startingPosition)),
      );
    }
  }

  process();
  return { results, gamestates, activated };
}

// Scene activation has a fixed order. Retain the last logical position (a
// motionless pointer can enter a new hotspot), then run entry and Always.
export function resolveSceneActivation(
  params: HotspotContext & {
    hotspots: Hotspot[];
    gamestates: GamestatesAccessor;
    interaction: PointerInteraction;
    position: Position | null;
    skipSceneEnter: boolean;
  },
) {
  const { hotspots, position, skipSceneEnter } = params;
  const hover = position
    ? resolvePointerActions({
        ...params,
        event: 'move',
        currentPosition: position,
        startingPosition: position,
      })
    : undefined;
  const results = hover?.results ?? [];
  if (results.some(endsInteraction)) return results;
  const origin = position ?? { top: 0, left: 0 };
  return results.concat(
    resolveSceneEntryHotspotActions({
      hotspots,
      skipSceneEnter,
      gamestates: hover?.gamestates ?? params.gamestates,
      execute: (hotspot, gamestates) =>
        handleHotspotAction({
          ...params,
          hotspot,
          gamestates,
          currentPosition: origin,
          startingPosition: origin,
        }),
    }),
  );
}
