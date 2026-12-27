import { replaceGamestateValues } from '../store/slices/gamestateSlice';
import type { AppStore, RootState } from '../store/store';

// The authored sound variable runs from mute (0) to full volume (3).
export function selectSoundVolume(state: RootState): number {
  return [0, 0.125, 0.5, 1][state.gamestate.byId[102].value] ?? 1;
}

const settings = [
  { id: 101, key: 'morpheus.transitionsEnabled', max: 1 },
  { id: 102, key: 'morpheus.soundLevel', max: 3 },
  { id: 104, key: 'morpheus.lowResolutionPanoramas', max: 1 },
];

export function trackPlayerPreferences(store: AppStore) {
  try {
    const values: Record<number, number> = {};
    for (const { id, key, max } of settings) {
      const saved = localStorage.getItem(key);
      if (saved === null) continue;
      const value = Number(saved);
      if (
        String(value) === saved &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= max
      ) {
        values[id] = value;
      }
    }
    store.dispatch(replaceGamestateValues(values));
  } catch (error) {
    console.warn('Could not load game preferences.', error);
  }

  let previous = store.getState().gamestate.byId;
  return store.subscribe(() => {
    const current = store.getState().gamestate.byId;
    if (previous === current) return;
    try {
      for (const { id, key } of settings) {
        if (current[id].value !== previous[id].value) {
          localStorage.setItem(key, String(current[id].value));
        }
      }
    } catch (error) {
      console.warn('Could not save game preferences.', error);
    }
    previous = current;
  });
}
