import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import type { ScriptResult } from './index';
import { pinStates } from './pins';

export const id = 1006;

export function execute(
  hotspot: Hotspot,
  gamestates: GamestatesAccessor,
): ScriptResult {
  const result: ScriptResult = {
    gamestateUpdates: [],
    allDone: !hotspot.defaultPass,
  };
  const stateId = hotspot.param1;
  const oldPin = gamestates.byId(stateId).value;
  const returnedPin = pinStates[oldPin - 1];
  if (returnedPin !== undefined) {
    result.gamestateUpdates.push(
      { stateId, value: 0 },
      { stateId: returnedPin, value: 1 },
    );
  }

  // Place only pins selected before this click, not the one just returned.
  pinStates.forEach((pin, index) => {
    if (pin !== returnedPin && gamestates.byId(pin).value === 1) {
      result.gamestateUpdates.push(
        { stateId: pin, value: 2 },
        { stateId, value: index + 1 },
      );
    }
  });
  return result;
}
