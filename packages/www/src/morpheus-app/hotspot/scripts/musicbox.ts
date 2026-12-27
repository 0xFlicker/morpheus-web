import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import type { ScriptResult } from './index';

export const id = 1002;

export function execute(
  hotspot: Hotspot,
  gamestates: GamestatesAccessor,
): ScriptResult {
  const result: ScriptResult = {
    gamestateUpdates: [],
    allDone: !hotspot.defaultPass,
  };
  if (hotspot.param1 !== 1) return result;

  // The original script carries the corrected incrementer into the next tube.
  let incrementer = gamestates.byId(1039).value;
  for (let tube = 0; tube < 3; tube += 1) {
    const instrument = gamestates.byId(1047 + tube).value;
    if (incrementer > 9 - instrument) incrementer = 16 - incrementer;
    if (instrument === 2 && incrementer === 8) incrementer = 7;
    if (instrument === 3 && incrementer > 7) incrementer = 6;
    result.gamestateUpdates.push({
      stateId: 1041 + tube,
      value: incrementer + instrument + 1,
    });
  }
  return result;
}
