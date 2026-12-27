import { isActive } from '@soapbubble/morpheus-client';
import type { Hotspot } from 'morpheus/casts/types';

import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import type { HotspotActionResult } from './handleHotspotAction';
import { gesture } from './matchers';

type ActionContext = {
  hotspots: Hotspot[];
  gamestates: GamestatesAccessor;
  execute: (
    hotspot: Hotspot,
    gamestates: GamestatesAccessor,
  ) => HotspotActionResult;
};

export function endsInteraction(result: HotspotActionResult) {
  return !!result.sceneTransition || !!result.gameCommand;
}

// One event has a live view of its writes, including writes from scripts and
// Always rules. Redux receives the same ordered results after evaluation.
export function resolveHotspotChain(
  { hotspots, gamestates, execute }: ActionContext,
  candidates: Hotspot[],
  mode: 'input' | 'hover' | 'control' | 'entry' | 'exit' = 'input',
) {
  const values = new Map<number, number>();
  const current: GamestatesAccessor = {
    byId(id) {
      const state = gamestates.byId(id);
      const value = values.get(id);
      return value === undefined ? state : { ...state, value };
    },
  };
  const results: HotspotActionResult[] = [];
  const activated: Hotspot[] = [];
  const always = hotspots.filter(gesture.isAlways);
  const active = (cast: Hotspot) => isActive({ cast, gamestates: current });
  const run = (hotspot: Hotspot) => {
    const result = execute(hotspot, current);
    results.push(result);
    activated.push(hotspot);
    for (const { stateId, value } of result.gamestateUpdates) {
      if (gamestates.byId(stateId).value === value) values.delete(stateId);
      else values.set(stateId, value);
    }
    return result;
  };

  // A later rule can enable an earlier one. Stop at a fixed point, a repeated
  // configuration, or the first transition. Match the native diagnostic bound.
  function settleAlways(): boolean {
    if (!always.length) return false;
    const seen = new Set<string>();
    for (let pass = 0; pass < 32; pass += 1) {
      const signature = JSON.stringify([...values].sort(([a], [b]) => a - b));
      if (seen.has(signature)) return false;
      seen.add(signature);
      for (const hotspot of always) {
        if (!active(hotspot)) continue;
        const result = run(hotspot);
        if (endsInteraction(result)) return true;
        if (result.allDone) break;
      }
    }
    throw new Error('Authored Always actions did not settle in 32 passes');
  }

  const lifecycle = mode === 'entry' || mode === 'exit';
  let ended = false;
  for (const hotspot of candidates) {
    // SceneEnter/SceneExit run before the original engine checks Enabled.
    if (!lifecycle && !active(hotspot)) continue;
    const result = run(hotspot);
    ended = endsInteraction(result);
    if (!ended && !lifecycle && result.gamestateUpdates.length) {
      ended = settleAlways();
    }
    if (ended || (mode === 'input' && result.allDone)) break;
  }
  if (!ended && mode === 'entry') ended = settleAlways();
  return { results, gamestates: current, activated, ended };
}

export function resolveAlwaysHotspotActions(params: ActionContext) {
  return resolveHotspotChain(params, [], 'entry').results;
}

export function resolveSceneEntryHotspotActions(
  params: ActionContext & {
    skipSceneEnter: boolean;
  },
) {
  const entries = params.skipSceneEnter
    ? []
    : params.hotspots.filter(gesture.isSceneEnter);
  return resolveHotspotChain(params, entries, 'entry').results;
}

export function resolveSceneExitHotspotActions(params: ActionContext) {
  return resolveHotspotChain(
    params,
    params.hotspots.filter(gesture.isSceneExit),
    'exit',
  ).results;
}
