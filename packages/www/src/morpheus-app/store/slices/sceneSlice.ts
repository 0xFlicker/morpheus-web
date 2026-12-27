import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { Scene } from 'morpheus/casts/types';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { createSelector } from 'reselect';
import { coversAuthoredStage } from 'morpheus/casts/presentation';

import { resetGame } from '@/morpheus-app/store/actions';
import { installLivingSaveRuntime } from '@/morpheus-app/store/actions';

export type SceneStackEntry = {
  sceneId: number;
  status: 'active' | 'background';
  loadedAt: number;
};

export type SceneState = {
  byId: Record<number, Scene>;
  stack: SceneStackEntry[];
  activeSceneId: number | null;
  returnSceneId: number | null;
  requestedSceneId: number | null;
  previousSceneId: number | null;
  helpReturnSceneId: number | null;
  activation: number;
};

const createInitialState = (): SceneState => ({
  byId: {},
  stack: [],
  activeSceneId: null,
  returnSceneId: null,
  requestedSceneId: null,
  previousSceneId: null,
  helpReturnSceneId: null,
  activation: 0,
});

const initialState = createInitialState();

export const loadScene = createAsyncThunk(
  'scene/loadScene',
  async (sceneId: number) => {
    const scene = await fetchScene(sceneId);
    if (!scene) {
      throw new Error(`Scene ${sceneId} not found`);
    }
    return scene;
  },
);

const sceneSlice = createSlice({
  name: 'scene',
  initialState,
  reducers: {
    scenePrefetched(state, action: PayloadAction<Scene>) {
      state.byId[action.payload.sceneId] = action.payload;
    },
    requestScene(state, action: PayloadAction<number>) {
      state.requestedSceneId = action.payload;
    },
    activateScene(state, action: PayloadAction<number>) {
      const sceneId = action.payload;
      const destination = state.byId[sceneId];
      if (!destination) {
        state.requestedSceneId = sceneId;
        return;
      }
      const source =
        state.activeSceneId === null ? null : state.byId[state.activeSceneId];
      // The engine remembers one normal predecessor (including GoBack), and
      // the last playable scene separately while navigating help or credits.
      if (source && source.sceneType < 5) {
        if (destination.sceneType < 5) state.previousSceneId = source.sceneId;
        else state.helpReturnSceneId = source.sceneId;
      }
      state.returnSceneId =
        destination.sceneType < 5
          ? state.previousSceneId
          : state.helpReturnSceneId;
      state.activation += 1;
      state.activeSceneId = sceneId;
      state.requestedSceneId = null;

      // Keep partial layers until an unconditional background replaces the
      // stage. Conditional full-stage casts are evaluated by the renderer.
      const replacesStage =
        destination.sceneType === 1 ||
        destination.casts.some(
          (cast) =>
            cast.initiallyEnabled &&
            !cast.comparators?.length &&
            coversAuthoredStage(cast),
        );
      state.stack = replacesStage
        ? []
        : state.stack.filter((entry) => entry.sceneId !== sceneId);
      for (const entry of state.stack) entry.status = 'background';
      state.stack.unshift({ sceneId, status: 'active', loadedAt: Date.now() });
    },
  },
  extraReducers: (builder) => {
    builder.addCase(resetGame, createInitialState);
    builder.addCase(installLivingSaveRuntime, (state, action) => {
      const { activeScene, returnScene } = action.payload;
      state.byId[activeScene.sceneId] = activeScene;
      if (returnScene) {
        state.byId[returnScene.sceneId] = returnScene;
      }
      state.activeSceneId = activeScene.sceneId;
      state.activation += 1;
      state.returnSceneId = returnScene?.sceneId ?? null;
      state.previousSceneId =
        activeScene.sceneType < 5 ? state.returnSceneId : null;
      state.helpReturnSceneId =
        activeScene.sceneType >= 5 ? state.returnSceneId : null;
      state.requestedSceneId = null;
      state.stack = [
        {
          sceneId: activeScene.sceneId,
          status: 'active',
          loadedAt: Date.now(),
        },
        ...(returnScene && returnScene.sceneId !== activeScene.sceneId
          ? [
              {
                sceneId: returnScene.sceneId,
                status: 'background' as const,
                loadedAt: Date.now(),
              },
            ]
          : []),
      ];
    });
    builder.addCase(loadScene.fulfilled, (state, action) => {
      state.byId[action.payload.sceneId] = action.payload;
    });
  },
});

export const { scenePrefetched, requestScene, activateScene } =
  sceneSlice.actions;

export default sceneSlice.reducer;

export const selectSceneById = (
  state: { scene: SceneState },
  sceneId: number,
) => state.scene.byId[sceneId];

export const selectSceneStack = (state: { scene: SceneState }) =>
  state.scene.stack;

export const selectActiveSceneId = (state: { scene: SceneState }) =>
  state.scene.activeSceneId;

export const selectStageScenes = createSelector(
  [
    (state: { scene: SceneState }) => state.scene.stack,
    (state: { scene: SceneState }) => state.scene.byId,
  ],
  (stack, byId) =>
    stack
      .map((entry) => byId[entry.sceneId])
      .filter((scene): scene is Scene => !!scene),
);
