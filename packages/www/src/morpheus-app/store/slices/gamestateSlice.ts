import { createSelector, createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { activateScene } from './sceneSlice';
import { fetchInitial } from '@soapbubble/morpheus-client/service/gameState';
import type { Gamestate } from 'morpheus/casts/types';
import {
  installLivingSaveRuntime,
  resetGame,
} from '@/morpheus-app/store/actions';

export type GamestateState = {
  byId: Record<number, Gamestate>;
};

// CStage mirrors the device's preferences before evaluating comparators.
// The authored table only contains zero placeholders for these states.
const defaultPreferences: Record<number, number> = {
  101: 1, // transitions on
  102: 3, // full volume
  103: 2, // full stage
  104: 0, // full-resolution panoramas
};

const initialGamestates = fetchInitial();

const createInitialState = (): GamestateState => ({
  byId: Object.fromEntries(
    initialGamestates.map((state) => [
      state.stateId,
      { ...state, value: defaultPreferences[state.stateId] ?? state.value },
    ]),
  ),
});

const initialState = createInitialState();

function withCurrentPreferences(
  current: GamestateState,
  replacement: GamestateState,
) {
  // A slot owns puzzle state. The current player owns the system settings.
  for (const key of Object.keys(defaultPreferences)) {
    const id = Number(key);
    replacement.byId[id].value = current.byId[id].value;
  }
  return replacement;
}

const gamestateSlice = createSlice({
  name: 'gamestate',
  initialState,
  reducers: {
    updateGamestate(
      state,
      action: PayloadAction<{ stateId: number; value: number }>,
    ) {
      const { stateId, value } = action.payload;
      const existing = state.byId[stateId];
      if (existing) {
        existing.value = value;
      }
    },
    replaceGamestateValues(
      state,
      action: PayloadAction<Record<number, number>>,
    ) {
      for (const [key, value] of Object.entries(action.payload)) {
        const existing = state.byId[Number(key)];
        if (existing) existing.value = value;
      }
    },
  },
  extraReducers: (builder) => {
    builder.addCase(resetGame, (state) =>
      withCurrentPreferences(state, createInitialState()),
    );
    builder.addCase(activateScene, (state, action) => {
      state.byId[100].value = Number(action.payload === 100100);
    });
    builder.addCase(installLivingSaveRuntime, (state, action) => {
      const replacement = createInitialState();
      for (const [key, value] of Object.entries(
        action.payload.envelope.gamestateValues,
      )) {
        const id = Number(key);
        const existing = replacement.byId[id];
        if (existing) {
          existing.value = value;
        }
      }
      replacement.byId[100].value = Number(
        action.payload.activeScene.sceneId === 100100,
      );
      return withCurrentPreferences(state, replacement);
    });
  },
});

export const { replaceGamestateValues, updateGamestate } =
  gamestateSlice.actions;

export default gamestateSlice.reducer;

export const selectGamestateById = (
  state: { gamestate: GamestateState },
  id: number,
) => state.gamestate.byId[id];

export const selectAllGamestates = (state: { gamestate: GamestateState }) =>
  state.gamestate.byId;

export type GamestatesAccessor = {
  byId: (id: number) => Gamestate;
};

export const selectGamestatesAccessor = createSelector(
  [(state: { gamestate: GamestateState }) => state.gamestate.byId],
  (byId): GamestatesAccessor => {
    return {
      byId(id: number) {
        const gamestate = byId[id];
        if (!gamestate) {
          throw new Error(
            `VariableNotFound ${id} inside ${Object.keys(byId).length} elements`,
          );
        }
        return gamestate;
      },
    };
  },
);
