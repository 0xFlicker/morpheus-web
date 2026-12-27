import type { Hotspot } from 'morpheus/casts/types';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import type { ScriptContext, ScriptResult } from './index';

export const id = 1007;

export function newSequence() {
  return { beats: 0, lastHotspot: null as Hotspot | null, lastDrum: -1 };
}

export function execute(
  hotspot: Hotspot,
  _gamestates: GamestatesAccessor,
  { state, mouseIsDown }: ScriptContext,
): ScriptResult {
  const result: ScriptResult = {
    gamestateUpdates: [],
    allDone: !hotspot.defaultPass,
  };
  if (!mouseIsDown) {
    state.drumSequence = newSequence();
    return result;
  }

  // Inline hotspots all have castId 0. The authored record identifies the
  // trigger, param1 selects an audio cast and param3 is its zero-based frame.
  const sequence = state.drumSequence;
  if (sequence.lastHotspot === hotspot) return result;
  sequence.lastHotspot = hotspot;
  const drum = hotspot.param3;
  if (sequence.lastDrum !== -1 && drum !== (sequence.lastDrum + 1) % 8) {
    return result;
  }

  sequence.lastDrum = drum;
  sequence.beats += 1;
  result.playFrame = { castId: hotspot.param1, frame: drum };
  if (sequence.beats > 12 && hotspot.param2 !== 0) {
    result.sceneTransition = { sceneId: hotspot.param2, dissolve: true };
    state.drumSequence = newSequence();
  }
  return result;
}
