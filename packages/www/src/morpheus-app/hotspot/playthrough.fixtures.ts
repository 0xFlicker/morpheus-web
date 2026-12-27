import { expect } from 'vitest';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { isCastActive } from '@soapbubble/morpheus-client';
import { mediaTransition } from 'morpheus/scene/mediaTransition';
import type { SceneTransitionRequest } from 'morpheus/scene/types';
import type { Scene } from 'morpheus/casts/types';
import { createAppStore } from '../store/store';
import { activateScene, scenePrefetched } from '../store/slices/sceneSlice';
import {
  selectGamestatesAccessor,
  updateGamestate,
} from '../store/slices/gamestateSlice';
import { sceneExitUpdates } from '../components/stageTransition';
import { getHotspotCandidates } from './hotspotEligibility';
import { createScriptState } from './scripts';
import {
  newPointerInteraction,
  resolvePointerActions,
  resolveSceneActivation,
} from './pointerActions';
import type { HotspotActionResult, Position } from './handleHotspotAction';

// Exercise the player reducers and gesture/lifecycle functions with the real
// authored records. Only the browser's async presentation boundary is simulated.
export class Replay {
  readonly store = createAppStore();
  readonly scripts = createScriptState();
  interaction = newPointerInteraction();
  position: Position | null = null;
  readonly commands: string[] = [];
  private start: Position | null = null;
  private active?: Scene;
  get scene() {
    if (!this.active) throw new Error('Replay has no active scene');
    return this.active;
  }
  get hotspots() {
    return getHotspotCandidates(this.scene);
  }
  get gamestates() {
    return selectGamestatesAccessor(this.store.getState());
  }
  value(id: number) {
    return this.gamestates.byId(id).value;
  }
  set(stateId: number, value: number) {
    this.store.dispatch(updateGamestate({ stateId, value }));
  }
  get context() {
    const history = this.store.getState().scene;
    return {
      isPanoScene: this.scene.sceneType === 1,
      previousSceneId: history.previousSceneId ?? undefined,
      helpReturnSceneId: history.helpReturnSceneId ?? undefined,
      transitionsEnabled: this.value(101) !== 0,
      scripts: { state: this.scripts, mouseIsDown: this.start !== null },
    };
  }

  async enter(sceneId: number, skipSceneEnter = false) {
    const scene = await fetchScene(sceneId);
    if (!scene) throw new Error(`Missing scene ${sceneId}`);
    if (this.active) {
      for (const { stateId, value } of sceneExitUpdates(
        this.active,
        this.gamestates,
      )) {
        this.set(stateId, value);
      }
    }
    this.active = scene;
    this.start = null;
    this.interaction = newPointerInteraction();
    this.store.dispatch(scenePrefetched(scene));
    this.store.dispatch(activateScene(sceneId));
    const actions = resolveSceneActivation({
      ...this.context,
      hotspots: this.hotspots,
      gamestates: this.gamestates,
      interaction: this.interaction,
      position: this.position,
      skipSceneEnter,
    });
    await this.apply(actions);
  }

  private async apply(results: HotspotActionResult[]) {
    for (const result of results) {
      for (const { stateId, value } of result.gamestateUpdates)
        this.set(stateId, value);
      if (result.gameCommand) this.commands.push(result.gameCommand);
      if (result.sceneTransition) {
        await this.enter(result.sceneTransition.sceneId);
        return;
      }
    }
  }

  async pointer(
    event: 'down' | 'move' | 'up' | 'click' | 'leave',
    position: Position,
    click = false,
  ) {
    if (event === 'down') this.start = position;
    const startingPosition = this.start ?? position;
    if (event === 'up') this.start = null;
    this.position = event === 'leave' ? null : position;
    const outcome = resolvePointerActions({
      ...this.context,
      hotspots: this.hotspots,
      gamestates: this.gamestates,
      interaction: this.interaction,
      event,
      currentPosition: position,
      startingPosition,
      click,
    });
    await this.apply(outcome.results);
    return outcome;
  }

  nextMedia(): SceneTransitionRequest | undefined {
    for (const cast of this.scene.casts) {
      if (!isCastActive({ cast, gamestates: this.gamestates })) continue;
      const next = mediaTransition(cast, this.scene.sceneId);
      if (next) return next;
    }
  }

  async wait(target: number) {
    for (let i = 0; i < 16 && this.scene.sceneId !== target; i++) {
      const next = this.nextMedia();
      if (!next)
        throw new Error(
          `No media completion from ${this.scene.sceneId} toward ${target}`,
        );
      await this.enter(next.sceneId);
    }
    expect(this.scene.sceneId).toBe(target);
  }
}
