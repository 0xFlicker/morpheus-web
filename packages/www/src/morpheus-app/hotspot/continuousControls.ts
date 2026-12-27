import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import { getActiveHotspots } from './hotspotEligibility';
import { hotspotRectMatchesPosition } from './matchers';
import { resolveHotspotChain } from './alwaysHotspots';
import {
  handleHotspotAction,
  type HotspotContext,
  type Position,
} from './handleHotspotAction';

export type ContinuousControlCapture = {
  hotspots: Hotspot[];
  startingPosition: Position;
  oldValues: ReadonlyMap<number, number>;
};

export function isContinuousControl(hotspot: Hotspot): boolean {
  return hotspot.type >= 5 && hotspot.type <= 8;
}

export function captureContinuousControls(params: {
  hotspots: Hotspot[];
  gamestates: GamestatesAccessor;
  position: Position;
}): ContinuousControlCapture | null {
  const hotspots = getActiveHotspots(
    params.hotspots.filter(isContinuousControl),
    params.gamestates,
  ).filter(hotspotRectMatchesPosition(params.position));
  if (!hotspots.length) return null;

  return {
    hotspots,
    startingPosition: params.position,
    oldValues: new Map(
      hotspots.map(({ param1 }) => [
        param1,
        params.gamestates.byId(param1).value,
      ]),
    ),
  };
}

export function updateCapturedContinuousControls(
  params: HotspotContext & {
    capture: ContinuousControlCapture;
    hotspots: Hotspot[];
    gamestates: GamestatesAccessor;
    currentPosition: Position;
  },
) {
  const { capture } = params;
  // Eligibility can change mid-drag, but only controls captured on press
  // participate. Settle each target before composing the next axis.
  return resolveHotspotChain(
    {
      hotspots: params.hotspots,
      gamestates: params.gamestates,
      execute: (hotspot, gamestates) =>
        handleHotspotAction({
          ...params,
          hotspot,
          gamestates,
          startingPosition: capture.startingPosition,
          oldValue: capture.oldValues.get(hotspot.param1),
        }),
    },
    capture.hotspots,
    'control',
  );
}
