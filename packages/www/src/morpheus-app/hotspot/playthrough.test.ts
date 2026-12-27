import { expect, it } from 'vitest';
import { Replay } from './playthrough.fixtures';
import { route, swiftChanges } from './playthrough.route';

it('replays the Apple cargo, engine and music box route using authored inputs', async () => {
  const game = new Replay();
  await game.enter(2000);
  const values = () =>
    Object.fromEntries(
      Object.values(game.store.getState().gamestate.byId).map((state) => [
        state.stateId,
        state.value,
      ]),
    );
  const expected = values();
  expect(Object.keys(expected)).toHaveLength(299);
  for (const [index, step] of route.entries()) {
    if (step[0] !== 'wait') expect(game.scene.sceneId).toBe(step[1]);
    if (step[0] === 'wait') {
      await game.wait(step[1]);
    } else if (step[0] === 'slide') {
      const [, source, stateId, value, fromX, fromY, toX, toY] = step;
      if (stateId === 1452) {
        expect([630, 635, 640, 1402, 1403].map((id) => game.value(id))).toEqual(
          [1, 1, 1, 16, 16],
        );
      }
      await game.pointer('down', { left: fromX, top: fromY });
      expect(game.interaction.capture?.hotspots.map((h) => h.param1)).toContain(
        stateId,
      );
      const end = { left: toX, top: toY };
      const { results } = await game.pointer('move', end);
      expect(results.flatMap((r) => r.gamestateUpdates)).toContainEqual({
        stateId,
        value,
      });
      if (game.scene.sceneId === source) await game.pointer('up', end);
    } else {
      const [gesture, , target, left, top] = step;
      expect(game.context.isPanoScene).toBe(gesture !== 'flat');
      const result = await game.pointer(
        gesture === 'hover' ? 'move' : 'click',
        { left, top },
      );
      expect(result.activated.map((h) => h.param1)).toContain(target);
      expect(game.scene.sceneId).toBe(target);
    }
    Object.assign(expected, swiftChanges[index + 1]);
    expect(
      values(),
      `state after step ${index + 1} (${step.join(' ')})`,
    ).toEqual(expected);
  }
  expect(game.scene.sceneId).toBe(224050);
  expect(game.store.getState().scene.returnSceneId).toBe(2240);
});

it('uses the newly pressed elevator button to select the trip from deck four', async () => {
  const game = new Replay();
  game.set(805, 3);
  await game.enter(434001);
  await game.wait(6004);
  await game.pointer('click', { left: 1507, top: 0 });
  expect(game.value(805)).toBe(2);
  expect(game.scene.sceneId).toBe(600042);
  await game.wait(2410);
});

it('changes each of the nine diagram buttons without moving the others', async () => {
  const game = new Replay();
  await game.enter(381060);
  const states = Array.from({ length: 9 }, (_, i) => 1391 + i);
  const expected = states.map((id) => game.value(id));
  let index = 0;
  for (const top of [270, 310, 355]) {
    for (const left of [210, 248, 299]) {
      await game.pointer('click', { left, top });
      expected[index] += 1;
      index += 1;
      expect(states.map((id) => game.value(id))).toEqual(expected);
    }
  }
});

it('returns to the map room after each pin and leaves through the solved route', async () => {
  const game = new Replay();
  await game.enter(8520);
  const click = (left: number, top: number) =>
    game.pointer('click', { left, top });
  // Pin tray x, map yaw, map x and y, and the state recording its pin.
  const placements = [
    [95, 2250, 350, 110, 2467],
    [175, 1400, 340, 150, 2465],
    [260, 2660, 480, 240, 2466],
    [340, 1250, 300, 290, 2464],
    [420, 1730, 470, 290, 2468],
    [510, 2550, 400, 180, 2469],
  ];
  for (const [i, [tray, yaw, x, y, state]] of placements.entries()) {
    await click(3150, 0);
    expect(game.scene.sceneId).toBe(852050);
    await click(tray, 220);
    expect(game.value(2458 + i)).toBe(1);
    await click(40, 40);
    await click(yaw, -100);
    await click(x, y);
    expect(game.value(state)).toBe(i + 1);
    expect(game.value(2458 + i)).toBe(2);
    await click(40, 40);
    expect(game.scene.sceneId).toBe(
      i === placements.length - 1 ? 852004 : 8520,
    );
  }
  await game.wait(8525);
});

it.each([
  [228, 8, 4210],
  [229, 9, 421045],
])(
  'checks the engine lever at authored y=%i before the overlapping click',
  async (top, value, destination) => {
    const game = new Replay();
    for (const id of [630, 635, 640]) game.set(id, 1);
    await game.enter(4210);
    await game.enter(421010);
    await game.pointer('down', { left: 564, top: 115 });
    await game.pointer('move', { left: 564, top });
    expect(game.value(1452)).toBe(value);
    if (game.scene.sceneId === 421010)
      await game.pointer('up', { left: 564, top }, true);
    expect(game.scene.sceneId).toBe(destination);
  },
);

it('keeps the scarab selectors independent across a held click, wraparound and the unlock', async () => {
  const game = new Replay();
  await game.enter(308350);
  const digits = () => [1320, 1325, 1330].map((id) => game.value(id));
  for (const [from, to] of [
    [94, 140],
    [151, 201],
    [208, 261],
  ]) {
    await game.pointer('down', { left: from, top: 197 });
    await game.pointer('up', { left: to, top: 197 }, true);
  }
  expect(digits()).toEqual([1, 1, 1]);
  for (let i = 2; i <= 10; i++) {
    await game.pointer('click', { left: 235, top: 197 });
    expect(digits()).toEqual([1, 1, i]);
  }
  await game.pointer('click', { left: 235, top: 197 });
  expect(digits()).toEqual([1, 1, 1]);
  for (const [left, digit] of [
    [120, 5],
    [170, 6],
    [235, 8],
  ]) {
    for (let i = 1; i < digit; i++)
      await game.pointer('click', { left, top: 197 });
  }
  expect(digits()).toEqual([5, 6, 8]);
  await game.pointer('click', { left: 201, top: 80 });
  expect(game.scene.sceneId).toBe(308303);
  expect(game.value(1303)).toBe(1);
});

it('resets a wrong carousel attempt and reaches the reward through all three weights', async () => {
  const game = new Replay();
  await game.enter(806051);
  const pull = async (left: number, top: number, x: number, y: number) => {
    await game.pointer('down', { left, top });
    await game.pointer('move', { left: x, top: y });
    await game.pointer('up', { left: x, top: y });
  };
  await pull(391, 87, 391, 249);
  await game.wait(806051);
  expect(game.value(8107)).toBe(0);
  for (const [count, y] of [
    [4, 155],
    [2, 228],
    [5, 290],
  ]) {
    for (let i = 0; i < count; i++) {
      await pull(310, y, 455, y);
      await game.wait(806051);
    }
  }
  expect([8009, 8010, 8011].map((id) => game.value(id))).toEqual([4, 2, 5]);
  await pull(391, 87, 391, 249);
  await game.wait(806066);
  expect(game.value(8100)).toBe(1);
  await game.wait(803070);
});
