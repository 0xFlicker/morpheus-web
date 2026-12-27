import { beforeAll, describe, expect, it } from 'vitest';
import { isActive } from '@soapbubble/morpheus-client';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { listScenes } from '@/lib/sceneCatalog';
import type { Hotspot } from 'morpheus/casts/types';
import { handleHotspotAction } from './handleHotspotAction';
import { isHotspotCandidate } from './hotspotEligibility';
import { Replay } from './playthrough.fixtures';

const scripts: Hotspot[] = [];
beforeAll(async () => {
  for (const { sceneId } of listScenes()) {
    const scene = await fetchScene(sceneId);
    if (!scene) throw new Error('Missing scene');
    scripts.push(
      ...scene.casts.filter(isHotspotCandidate).filter((h) => h.type >= 1000),
    );
  }
});

function authored(type: number, param1: number) {
  const hotspot = scripts.find((h) => h.type === type && h.param1 === param1);
  if (!hotspot) throw new Error('Missing script hotspot');
  return hotspot;
}

function activate(game: Replay, hotspot: Hotspot, mouseIsDown = false) {
  const position = { left: hotspot.rectLeft, top: hotspot.rectTop };
  const result = handleHotspotAction({
    hotspot,
    gamestates: game.gamestates,
    isPanoScene: false,
    currentPosition: position,
    startingPosition: position,
    scripts: { state: game.scripts, mouseIsDown },
  });
  for (const { stateId, value } of result.gamestateUpdates)
    game.set(stateId, value);
  return result;
}

describe('shipped hotspot scripts', () => {
  it('collects each tapestry once into the next available frame', async () => {
    const game = new Replay();
    await game.enter(775522);
    await game.pointer('click', { left: 310, top: 200 });
    expect([2135, 2124, 2122, 2112].map((id) => game.value(id))).toEqual([
      1, 0, 2, 2,
    ]);
    expect(
      isActive({ cast: authored(1000, 2), gamestates: game.gamestates }),
    ).toBe(false);
    for (let i = 3; i <= 11; i++) {
      activate(game, authored(1000, i));
      expect(game.value(2122 + i)).toBe(0);
      expect(game.value(2110 + i)).toBe(i);
    }
  });

  it('counts three ingredients within one session, resets the counter independently of lights', () => {
    const game = new Replay();
    const other = new Replay();
    for (const i of [1, 2])
      expect(activate(game, authored(1001, i)).sceneTransition).toBeUndefined();
    expect(activate(other, authored(1001, 3)).sceneTransition).toBeUndefined();
    expect(activate(game, authored(1001, 3)).sceneTransition?.sceneId).toBe(
      306064,
    );
    expect(game.value(876)).toBe(1);
    for (const i of [4, 1])
      expect(activate(game, authored(1001, i)).sceneTransition).toBeUndefined();
    expect([864, 865, 866, 867].map((id) => game.value(id))).toEqual([
      0, 1, 1, 1,
    ]);
    for (let i = 1; i <= 12; i++) {
      const fresh = new Replay();
      for (const expected of [1, 0]) {
        activate(fresh, authored(1001, i));
        expect(fresh.value(863 + i)).toBe(expected);
      }
    }
  });

  it('carries the corrected music box incrementer between tubes', () => {
    const game = new Replay();
    game.set(1039, 8);
    game.set(1047, 2);
    activate(game, authored(1002, 1));
    expect([1041, 1042, 1043].map((id) => game.value(id))).toEqual([10, 8, 8]);
  });

  it('selects, exchanges and returns map pins without losing a pin', () => {
    const game = new Replay();
    activate(game, authored(1005, 2458));
    activate(game, authored(1005, 2459));
    expect([2458, 2459].map((id) => game.value(id))).toEqual([0, 1]);
    activate(game, authored(1006, 2465));
    expect([2459, 2465].map((id) => game.value(id))).toEqual([2, 2]);
    activate(game, authored(1005, 2460));
    activate(game, authored(1006, 2465));
    expect([2459, 2460, 2465].map((id) => game.value(id))).toEqual([1, 2, 3]);
    activate(game, authored(1005, 2459));
    activate(game, authored(1006, 2465));
    expect([2459, 2460, 2465].map((id) => game.value(id))).toEqual([0, 1, 0]);
  });

  it('plays each raw drum frame once per enter, resets on release, and solves on two passes', () => {
    const game = new Replay();
    const drums = scripts
      .filter((h) => h.type === 1007 && h.gesture === 3)
      .sort((a, b) => a.param3 - b.param3);
    const up = scripts.find((h) => h.type === 1007 && h.gesture === 1);
    if (!up) throw new Error('Missing drum release');
    expect(drums).toHaveLength(8);
    expect(activate(game, drums[0]).playFrame).toBeUndefined();
    expect(activate(game, drums[0], true).playFrame).toEqual({
      castId: 710010,
      frame: 0,
    });
    expect(activate(game, drums[0], true).playFrame).toBeUndefined();
    for (const drum of drums.slice(1)) activate(game, drum, true);
    activate(game, up);
    for (let i = 0; i < 16; i++) {
      const beat = activate(game, drums[i % 8], true);
      expect(beat.playFrame).toEqual({ castId: 710010, frame: i % 8 });
      expect(beat.sceneTransition?.sceneId).toBe(i === 15 ? 710049 : undefined);
    }
  });

  it('makes instruments exclusive and honors the clear command', () => {
    const game = new Replay();
    const instruments = [2106, 2107, 2100, 2099, 2109, 2108];
    for (const target of [...instruments, 1]) {
      activate(game, authored(1009, target));
      expect(instruments.map((id) => game.value(id))).toEqual(
        instruments.map((id) => Number(id === target)),
      );
    }
  });
});
