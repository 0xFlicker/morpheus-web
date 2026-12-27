import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import type { ScriptResult } from './index';

export const id = 1005;
export const pinStates = [2458, 2459, 2460, 2461, 2462, 2463] as const;

export function execute(
  hotspot: Hotspot,
  gamestates: GamestatesAccessor,
): ScriptResult {
  const result: ScriptResult = {
    gamestateUpdates: [],
    allDone: !hotspot.defaultPass,
  };
  for (const stateId of pinStates) {
    const value = gamestates.byId(stateId).value;
    if (value === 1) {
      result.gamestateUpdates.push({ stateId, value: 0 });
    } else if (stateId === hotspot.param1 && value !== 2) {
      result.gamestateUpdates.push({ stateId, value: 1 });
    }
  }
  return result;
}
