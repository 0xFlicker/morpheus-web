import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGenesisLivingSaveEnvelope } from '../store/livingSaveCoordinator';
import { resetGame } from '../store/actions';
import { replaceGamestateValues } from '../store/slices/gamestateSlice';
import { createAppStore } from '../store/store';
import { selectSoundVolume, trackPlayerPreferences } from './playerPreferences';

afterEach(() => vi.unstubAllGlobals());

describe('full-game player preferences', () => {
  it('keeps the untouched save at the authored defaults until play begins', () => {
    const fresh = createGenesisLivingSaveEnvelope();
    const live = createAppStore().getState();
    const ids = [101, 102, 103, 104];
    expect(ids.map((id) => fresh.gamestateValues[id])).toEqual([0, 0, 0, 0]);
    expect(ids.map((id) => live.gamestate.byId[id].value)).toEqual([
      1, 3, 2, 0,
    ]);
  });

  it('keeps device settings across journeys, storing only the three persistent preferences', () => {
    const storage = new Map<string, string>();
    const setItem = vi.fn((key: string, value: string) =>
      storage.set(key, value),
    );
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem,
    });
    const store = createAppStore();
    const stop = trackPlayerPreferences(store);
    expect(selectSoundVolume(store.getState())).toBe(1);
    store.dispatch(
      replaceGamestateValues({ 101: 0, 102: 1, 103: 1, 104: 1, 1309: 4 }),
    );
    store.dispatch(resetGame());
    expect(selectSoundVolume(store.getState())).toBe(0.125);
    expect(store.getState().gamestate.byId[1309].value).toBe(0);
    expect(setItem).toHaveBeenCalledTimes(3);
    stop();
    store.dispatch(replaceGamestateValues({ 102: 3 }));
    const next = createAppStore();
    const unsubscribe = trackPlayerPreferences(next);
    expect(
      [101, 102, 103, 104].map(
        (id) => next.getState().gamestate.byId[id].value,
      ),
    ).toEqual([0, 1, 2, 1]);
    next.dispatch(replaceGamestateValues({ 102: 2 }));
    expect(selectSoundVolume(next.getState())).toBe(0.5);
    next.dispatch(replaceGamestateValues({ 102: 0 }));
    expect(selectSoundVolume(next.getState())).toBe(0);
    unsubscribe();
  });

  it('ignores invalid, missing or out-of-bounds preferences', () => {
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key === 'morpheus.soundLevel' ? '4' : ''),
    });
    const store = createAppStore();
    const stop = trackPlayerPreferences(store);
    expect(store.getState().gamestate.byId[101].value).toBe(1);
    expect(selectSoundVolume(store.getState())).toBe(1);
    stop();
  });
});
