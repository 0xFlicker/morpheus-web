import { describe, expect, it } from 'vitest';
import {
  createGamestatesAccessor,
  createHotspot,
} from './harnessClick.fixtures';
import { newPointerInteraction, resolvePointerActions } from './pointerActions';
import { Replay } from './playthrough.fixtures';

describe('continuous control ownership', () => {
  it('retains the press value across Always changes during a drag', () => {
    const control = createHotspot({
      type: 7,
      gesture: 3,
      param1: 10,
      rectTop: 0,
      rectBottom: 100,
      rectLeft: 0,
      rectRight: 100,
    });
    const rule = createHotspot({
      type: 9,
      gesture: 6,
      param1: 20,
      param2: 1,
      comparators: [{ gameStateId: 10, testType: 2, value: 0 }],
    });
    const startingPosition = { top: 50, left: 50 };
    const interaction = newPointerInteraction();
    let gamestates = createGamestatesAccessor({
      10: { value: 0, maxValue: 10 },
      20: { value: 0, maxValue: 1 },
    });
    function drag(event: 'down' | 'move', top: number) {
      gamestates = resolvePointerActions({
        hotspots: [control, rule],
        interaction,
        gamestates,
        event,
        startingPosition,
        currentPosition: { top, left: 50 },
        isPanoScene: false,
      }).gamestates;
    }
    drag('down', 50);
    drag('move', 70);
    expect(gamestates.byId(10).value).toBe(1);
    expect(gamestates.byId(20).value).toBe(1);
    drag('move', 100);
    expect(gamestates.byId(10).value).toBe(4);
    expect(interaction.capture?.hotspots).toEqual([control]);
  });

  it('captures the MouseEnter cargo slider through release and both movie completions', async () => {
    const game = new Replay();
    game.set(800, 1);
    game.set(1011, 2);
    await game.enter(202019);
    const start = { top: 124, left: 441 };
    await game.pointer('move', start);
    expect(game.value(1011)).toBe(2);
    await game.pointer('down', start);
    expect(
      game.interaction.capture?.hotspots.map((spot) => [
        spot.param1,
        spot.gesture,
      ]),
    ).toEqual([[1011, 3]]);
    await game.pointer('move', { ...start, top: 159 });
    expect(game.value(1011)).toBe(3);
    await game.pointer('up', { ...start, top: 190 });
    expect(game.value(800)).toBe(2);
    expect(game.value(1011)).toBe(0);
    expect(game.scene.sceneId).toBe(202014);
    await game.wait(202015);
    await game.wait(203019);
  });

  it('leaves a control as soon as a drag crosses its Always threshold', async () => {
    const game = new Replay();
    await game.enter(105051);
    await game.pointer('down', { top: 267, left: 322 });
    // The same eight pointer samples in the Swift player trigger the movie
    // at sample seven. The last movement must not update the old control.
    for (const top of [284, 300, 317, 333, 350, 366]) {
      await game.pointer('move', { top, left: 322 });
      expect(game.scene.sceneId).toBe(105051);
    }
    await game.pointer('move', { top: 383, left: 322 });
    expect(game.scene.sceneId).toBe(105062);
    await game.pointer('move', { top: 399, left: 322 });
    await game.pointer('up', { top: 399, left: 322 });
    expect(game.value(1000)).toBe(9);
    expect(game.value(500)).toBe(1);
  });

  it('tracks all 15 temperature gauge positions without jumping across the dial', async () => {
    const game = new Replay();
    await game.enter(302092);
    const point = (value: number) => {
      const angle = ((20 + (120 * value) / 14) * Math.PI) / 180;
      return {
        left: 520 + Math.round(44 * Math.sin(angle)),
        top: 150 - Math.round(44 * Math.cos(angle)),
      };
    };
    await game.pointer('down', point(0));
    await game.pointer('move', point(14));
    expect(game.value(835)).toBe(0);
    const positions = Array.from({ length: 15 }, (_, i) => i);
    for (const value of [...positions, ...positions.slice(0, -1).reverse()]) {
      await game.pointer('move', point(value));
      expect(game.value(835)).toBe(value);
    }
    await game.pointer('up', point(0));
    expect(game.interaction.capture).toBeNull();
  });

  it('finishes a cargo release at the bottom viewport boundary', async () => {
    const game = new Replay();
    await game.enter(105051);
    await game.pointer('down', { top: 267, left: 322 });
    await game.pointer('up', { top: 400, left: 320 });
    expect(game.value(1000)).toBe(10);
    expect(game.value(500)).toBe(1);
    expect(game.scene.sceneId).toBe(105062);
  });

  it.each([
    [414052, 1402, 635, 1404],
    [412052, 1403, 630, 1406],
  ])(
    'commits scene %i on MouseUp and resets the slider in the same chain',
    async (sceneId, slider, ready, toggle) => {
      const game = new Replay();
      await game.enter(sceneId);
      const start = { top: 277, left: 326 };
      const end = { top: 277, left: 59 };
      await game.pointer('down', start);
      await game.pointer('move', end);
      expect(game.value(slider)).toBe(1);
      expect(game.value(ready)).toBe(0);
      const result = await game.pointer('up', end);
      expect(
        result.activated
          .filter((spot) => spot.gesture === 1)
          .map((spot) => spot.param1),
      ).toEqual([slider, ready, toggle, slider]);
      expect(game.value(ready)).toBe(1);
      expect(game.value(toggle)).toBe(0);
      expect(game.value(slider)).toBe(16);
    },
  );

  it('checks release eligibility after a final movement above the threshold', async () => {
    const game = new Replay();
    await game.enter(412052);
    game.set(1403, 1);
    await game.pointer('down', { top: 277, left: 326 });
    const release = await game.pointer('up', { top: 277, left: 356 });
    expect(game.value(1403)).toBe(2);
    expect(release.activated.map((spot) => spot.param1)).toEqual([1403]);
    expect(game.value(630)).toBe(0);
  });
});
