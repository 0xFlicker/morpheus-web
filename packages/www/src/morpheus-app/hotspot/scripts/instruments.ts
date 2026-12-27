import type { Hotspot } from 'morpheus/casts/types';
import type { ScriptResult } from './index';

export const id = 1009;

// The authored callback clears the other five instruments on every selection.
const instruments = [2106, 2107, 2100, 2099, 2109, 2108];

export function execute(hotspot: Hotspot): ScriptResult {
  return {
    gamestateUpdates: instruments.map((stateId) => ({
      stateId,
      value: Number(hotspot.param2 === 1 && hotspot.param1 === stateId),
    })),
    allDone: !hotspot.defaultPass,
  };
}
