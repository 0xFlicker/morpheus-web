import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';

import * as tapestry from './tapestry';
import * as influxor from './influxor';
import * as instruments from './instruments';
import * as musicbox from './musicbox';
import * as pins from './pins';
import * as mapPins from './mapPins';
import * as drums from './drums';

export type ScriptResult = {
  gamestateUpdates: Array<{ stateId: number; value: number }>;
  sceneTransition?: { sceneId: number; dissolve: boolean; startAngle?: number };
  playFrame?: { castId: number; frame: number };
  allDone: boolean;
};

// The original scripts keep counters for one game, independent of the save's
// visible states. Never share them between slots, explorers, or preview tools.
export function createScriptState() {
  return {
    ingredients: 0,
    drumSequence: drums.newSequence(),
  };
}

export type ScriptContext = {
  state: ReturnType<typeof createScriptState>;
  mouseIsDown: boolean;
};

type ScriptModule = {
  id: number;
  execute: (
    hotspot: Hotspot,
    gamestates: GamestatesAccessor,
    context: ScriptContext,
  ) => ScriptResult;
};

const scripts: ScriptModule[] = [
  tapestry,
  influxor,
  instruments,
  musicbox,
  pins,
  mapPins,
  drums,
];

export function getScript(type: number): ScriptModule | null {
  return scripts.find((script) => script.id === type) ?? null;
}
