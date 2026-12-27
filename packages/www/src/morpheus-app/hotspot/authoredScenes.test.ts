import { describe, expect, it } from 'vitest';
import { getMorpheusMap } from '@soapbubble/morpheus-client/service/map';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { isActive } from '@soapbubble/morpheus-client';
import { mediaTransition } from 'morpheus/scene/mediaTransition';
import { movieTiming } from 'morpheus/casts/components/Videos';
import { listScenes } from '@/lib/sceneCatalog';
import { Replay } from './playthrough.fixtures';

describe('Apple map and playback invariants', () => {
  it('resolves every reference, keeping inline hotspots and the first copy of each media cast', async () => {
    const scenes = await Promise.all(
      listScenes().map((s) => fetchScene(s.sceneId)),
    );
    expect(scenes).toHaveLength(1849);
    expect(scenes.every((s) => s !== undefined)).toBe(true);
    const globe = await fetchScene(1230);
    expect(globe?.casts.filter((c) => c.castId === 123080)).toHaveLength(1);
    const ladder = await fetchScene(415050);
    expect(ladder?.casts.filter((c) => c.castId === 0)).toHaveLength(8);
    for (const record of getMorpheusMap()) {
      if (
        record.type === 'MovieSpecialCast' &&
        !record.data.audioOnly &&
        !record.data.image
      ) {
        expect(movieTiming(record.data).start).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it.each([
    [421057, 421065],
    [421049, 421065],
    [421058, 421061],
    [421051, 421061],
    [381001, 6003],
    [434001, 6004],
    [241001, 6002],
  ])(
    'routes movie %i to the corrected destination %i',
    async (id, destination) => {
      const movie = (await fetchScene(id))?.casts.find((c) => c.castId === id);
      expect(movie).toMatchObject({ nextSceneId: destination });
      if (!movie) throw new Error('Missing movie');
      expect(mediaTransition(movie, id)?.sceneId).toBe(destination);
    },
  );

  it('latches both ladder positions and blocks movement until retracted', async () => {
    const game = new Replay();
    await game.enter(415050);
    const ladder = () => [game.value(1448), game.value(1449)];
    expect(ladder()).toEqual([0, 2]);
    await game.pointer('click', { left: 470, top: 250 });
    expect(ladder()).toEqual([1, 1]);
    await game.pointer('click', { left: 560, top: 270 });
    expect(game.scene.sceneId).toBe(415050);
    expect(ladder()).toEqual([1, 1]);
    await game.pointer('click', { left: 150, top: 260 });
    expect(ladder()).toEqual([0, 2]);
    await game.pointer('click', { left: 560, top: 270 });
    expect(game.scene.sceneId).toBe(421040);
  });

  it('ends gym narration on arrival without waiting for a click', async () => {
    const game = new Replay();
    await game.enter(2510);
    expect(game.value(496)).toBe(1);
    const narration = game.scene.casts.find((c) =>
      c.comparators.some((test) => test.gameStateId === 496),
    );
    if (!narration) throw new Error('Missing gym narration');
    expect(isActive({ cast: narration, gamestates: game.gamestates })).toBe(
      false,
    );
  });

  it('runs the carousel entry before each retained still advances', async () => {
    const game = new Replay();
    await game.enter(806051);
    for (const id of [8006, 8007, 8008])
      expect(game.gamestates.byId(id).maxValue).toBe(5);
    for (const digit of [1, 2]) {
      await game.pointer('down', { left: 310, top: 155 });
      await game.pointer('move', { left: 455, top: 155 });
      await game.pointer('up', { left: 455, top: 155 });
      expect(game.scene.sceneId).toBe(806048);
      expect(game.value(8006)).toBe(0);
      await game.wait(806051);
      expect(game.value(8009)).toBe(digit);
    }
  });

  it('honors the system controls and their state-dependent return target', async () => {
    const game = new Replay();
    await game.enter(1120);
    await game.enter(100100);
    const click = (left: number, top: number) =>
      game.pointer('click', { left, top });
    expect(game.value(100)).toBe(1);
    for (const [x, level] of [
      [430, 0],
      [460, 1],
      [470, 2],
      [500, 3],
    ]) {
      await click(x, 120);
      expect(game.value(102)).toBe(level);
    }
    for (const [x, value] of [
      [500, 1],
      [450, 0],
    ]) {
      await click(x, 240);
      expect(game.value(104)).toBe(value);
      await click(x, 300);
      expect(game.value(101)).toBe(1 - value);
    }
    await click(450, 180);
    expect(game.value(103)).toBe(0);
    await click(490, 180);
    expect(game.value(103)).toBe(2);
    for (const [y, command] of [
      [120, 'saveGame'],
      [180, 'newGame'],
      [300, 'openGame'],
    ] as const) {
      const { results } = await click(200, y);
      expect(results.at(-1)?.gameCommand).toBe(command);
    }
    await click(320, 200);
    expect(game.scene.sceneId).toBe(1120);
    expect(game.value(100)).toBe(0);
  });

  it('uses the authored quit sequence and leaves the terminal handoff without requiring a surface', async () => {
    const game = new Replay();
    await game.enter(100104);
    await game.pointer('move', { left: 320, top: 200 });
    expect(game.scene.sceneId).toBe(895065);
    await game.wait(895066);
    expect(game.scene.casts.every((c) => c.castId === 0)).toBe(true);
    expect(game.commands).toEqual(['quit']);
  });

  it('distinguishes normal Go Back from the help return and uses the alternate scene when movies are off', async () => {
    const game = new Replay();
    await game.enter(1120);
    await game.enter(112060);
    await game.enter(100112);
    await game.pointer('click', { left: 320, top: 200 });
    expect(game.scene.sceneId).toBe(112060);
    await game.pointer('click', { left: 320, top: 200 });
    expect(game.scene.sceneId).toBe(1120);
    expect(game.context.previousSceneId).toBe(112060);
    await game.enter(2000);
    game.set(101, 0);
    const result = await game.pointer('click', { left: 1790, top: 0 });
    expect(result.results[0].preTransitionRotation).toBeUndefined();
    expect(game.scene.sceneId).toBe(2040);
  });

  it('keeps missing destinations inert and carries help history through the whole credits loop', async () => {
    const game = new Replay();
    await game.enter(2620);
    const missing = game.hotspots.find((h) => h.param1 === 262020);
    if (!missing) throw new Error('Missing original hotspot');
    const position = { left: missing.rectLeft, top: missing.rectTop };
    await game.pointer('click', position);
    expect(game.value(1028)).toBe(1);
    const hit = await game.pointer('click', position);
    expect(hit.activated).toContain(missing);
    expect(game.scene.sceneId).toBe(2620);
    await game.enter(100200);
    for (let i = 1; i <= 11; i += 1) {
      const id = 100200 + (i % 11);
      expect(game.nextMedia()?.sceneId).toBe(id);
      await game.enter(id);
      expect(game.context.helpReturnSceneId).toBe(2620);
    }
    await game.pointer('click', { left: 320, top: 200 });
    expect(game.scene.sceneId).toBe(2620);
  });
});
