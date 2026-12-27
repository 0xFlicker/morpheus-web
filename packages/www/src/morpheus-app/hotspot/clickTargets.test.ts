import { summarizeHotspot } from '@/lib/game-control-protocol';
import { describe, expect, it } from 'vitest';
import { goBackPosition, findClickPosition } from './clickTargets';
import { Replay } from './playthrough.fixtures';
import { carriedItem, resolveCursor, resolveTouchCursor } from './handlers';
import {
  createGamestatesAccessor,
  createHotspot,
} from './harnessClick.fixtures';
import { getActiveHotspots } from './hotspotEligibility';
import { executeHarnessHotspotClick } from './harnessClick';

function context(game: Replay) {
  return {
    ...game.context,
    hotspots: game.hotspots,
    gamestates: game.gamestates,
  };
}

describe('reachable click targets', () => {
  it('uses the same pass-through chain for a retained touch and an exact harness click', async () => {
    const game = new Replay();
    await game.enter(112040);
    const cursor = resolveTouchCursor(context(game), null);
    expect(cursor?.id).toBe(10005);
    if (!cursor?.action) throw new Error('Missing Go Back action');
    const result = executeHarnessHotspotClick({
      ...game.context,
      scene: game.scene,
      gamestates: game.gamestates,
      hotspot: summarizeHotspot(game.hotspots[1]),
    });
    expect(result).toMatchObject({
      outcome: 'applied',
      actionResult: {
        gamestateUpdates: [{ stateId: 1062, value: 1 }],
        sceneTransition: { sceneId: 112041 },
      },
    });
    expect(game.value(1062)).toBe(0);
    await game.pointer('click', cursor.action);
    expect(game.value(1062)).toBe(1);
    expect(game.scene.sceneId).toBe(112041);
  });

  it('skips a blocker enabled by an earlier click without committing any previews', async () => {
    const game = new Replay();
    await game.enter(806019);
    game.set(8015, 1);
    const point = goBackPosition(context(game), { left: 320, top: 200 });
    expect(point).toEqual({ left: 0, top: 200 });
    if (!point) throw new Error('Missing reachable point');
    await game.pointer('click', point);
    expect(game.value(8015)).toBe(1);
    expect(game.scene.sceneId).toBe(8060);
  });

  it('can reach a single pixel between two inclusive blockers', () => {
    const back = createHotspot({
      rectLeft: 0,
      rectRight: 640,
      type: 0,
      param1: 2000,
      cursorShapeWhenActive: 10005,
    });
    const blockers = [
      createHotspot({ rectLeft: 0, rectRight: 100 }),
      createHotspot({ rectLeft: 102, rectRight: 640 }),
    ];
    const ctx = {
      gamestates: createGamestatesAccessor({}),
      isPanoScene: false,
      hotspots: [...blockers, back],
    };
    expect(findClickPosition(ctx, back)).toEqual({ left: 101, top: 20 });
    blockers[1].rectLeft = 101;
    expect(goBackPosition(ctx)).toBeUndefined();
  });

  it('accounts for Always transitions after pass-through setup', () => {
    const setup = createHotspot({
      type: 9,
      param1: 10,
      param2: 1,
      defaultPass: true,
    });
    const always = createHotspot({
      type: 0,
      gesture: 6,
      param1: 2000,
      comparators: [{ gameStateId: 10, testType: 0, value: 1 }],
    });
    const back = createHotspot({
      type: 0,
      param1: 1050,
      cursorShapeWhenActive: 10005,
    });
    const gamestates = createGamestatesAccessor({ 10: { value: 0 } });
    expect(
      goBackPosition({
        gamestates,
        isPanoScene: false,
        hotspots: [setup, always, back],
      }),
    ).toBeUndefined();
    expect(gamestates.byId(10).value).toBe(0);
  });

  it('rechecks ladder eligibility after the first click changes the controls', async () => {
    const game = new Replay();
    await game.enter(415050);
    expect(goBackPosition(context(game))).toBeDefined();
    await game.pointer('click', { left: 470, top: 250 });
    expect(goBackPosition(context(game))).toBeUndefined();
    await game.pointer('click', { left: 150, top: 260 });
    expect(goBackPosition(context(game))).toBeDefined();
  });
});

describe('player cursors', () => {
  it('resolves dynamic cursors in authored order and never replays a captured slider as a click', () => {
    const point = { left: 30, top: 20 };
    const dynamic = createHotspot({ type: 12, param1: 10, param2: 10000 });
    const slider = createHotspot({ type: 6, param1: 10 });
    const context = {
      gamestates: createGamestatesAccessor({ 10: { value: 3 } }),
      isPanoScene: false,
      hotspots: [dynamic, slider, createHotspot({})],
    };
    expect(resolveCursor(context, point, [slider]).id).toBe(10003);
    dynamic.param2 = 90000;
    expect(resolveTouchCursor(context, point)).toEqual({
      id: 10008,
      action: undefined,
    });
    expect(resolveCursor(context, { left: 500, top: 200 }, [slider]).id).toBe(
      10009,
    );
  });

  it('follows the serum pickup, closed box, travel, and use through actual active hotspots', async () => {
    const game = new Replay();
    const current = () =>
      carriedItem(getActiveHotspots(game.hotspots, game.gamestates))?.id;
    await game.enter(351052);
    expect(current()).toBeUndefined();
    await game.pointer('click', { left: 350, top: 280 });
    expect(current()).toBe(10012);
    await game.pointer('click', { left: 340, top: 100 });
    expect(game.scene.sceneId).toBe(351055);
    expect(current()).toBeUndefined();
    await game.enter(2000);
    expect(current()).toBe(10012);
    await game.enter(321072);
    // A full player click clears the old bottle and picks up this one.
    await game.pointer('click', { left: 420, top: 260 });
    expect([game.value(860), game.value(863)]).toEqual([0, 1]);
    expect(current()).toBe(10012);
    await game.pointer('click', { left: 420, top: 260 });
    expect(current()).toBeUndefined();
  });
});
