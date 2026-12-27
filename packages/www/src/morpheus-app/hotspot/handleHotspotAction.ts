import { ACTION_TYPES } from 'morpheus/constants';
import type { Hotspot } from 'morpheus/casts/types';
import type { SceneTransitionRequest } from 'morpheus/scene/types';
import { normalizeAngle } from 'morpheus/scene/panoramaCoordinates';
import { findScene } from '@/lib/sceneCatalog';
import type { GamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import {
  createScriptState,
  getScript,
  type ScriptContext,
  type ScriptResult,
} from './scripts';

export type Position = { top: number; left: number };
export type GameCommand = 'newGame' | 'saveGame' | 'openGame' | 'quit';

export type HotspotActionResult = ScriptResult & {
  sceneTransition?: SceneTransitionRequest;
  preTransitionRotation?: { yaw3600: number; pitch: number };
  gameCommand?: GameCommand;
};

export type HotspotContext = {
  previousSceneId?: number;
  helpReturnSceneId?: number;
  isPanoScene: boolean;
  transitionsEnabled?: boolean;
  scripts?: ScriptContext;
};

export function hotspotCenter(hotspot: Hotspot): number {
  const { rectLeft, rectRight } = hotspot;
  let center = Math.trunc((rectLeft + rectRight) / 2);
  if (rectLeft > rectRight) center += 1800;
  return ((center % 3600) + 3600) % 3600;
}

export function handleHotspotAction(
  params: HotspotContext & {
    hotspot: Hotspot;
    gamestates: GamestatesAccessor;
    currentPosition: Position;
    startingPosition: Position;
    oldValue?: number;
  },
): HotspotActionResult {
  const {
    hotspot,
    gamestates,
    currentPosition,
    startingPosition,
    previousSceneId,
    helpReturnSceneId,
    isPanoScene,
    transitionsEnabled = true,
    oldValue,
  } = params;
  const { param1, param2, param3 } = hotspot;
  const result: HotspotActionResult = {
    gamestateUpdates: [],
    allDone: !hotspot.defaultPass,
  };
  const actionType = ACTION_TYPES[hotspot.type];
  const set = (stateId: number, value: number) => {
    if (gamestates.byId(stateId).value !== value) {
      result.gamestateUpdates.push({ stateId, value });
    }
  };

  switch (actionType) {
    case 'GoBack':
    case 'ReturnFromHelp':
    case 'DissolveTo':
    case 'ChangeScene': {
      const goBack = actionType === 'GoBack';
      const changeScene = actionType === 'ChangeScene';
      const target = goBack
        ? previousSceneId
        : actionType === 'ReturnFromHelp'
          ? helpReturnSceneId
          : changeScene && !transitionsEnabled
            ? param2
            : param1;
      // CHotSpot::DoChangeScene checks the target before starting a sweep.
      if (!target || !findScene(target)) break;
      const center = hotspotCenter(hotspot);
      if (isPanoScene && changeScene && transitionsEnabled && param1 !== 0) {
        result.preTransitionRotation = { yaw3600: center, pitch: 0 };
      }
      result.sceneTransition = {
        sceneId: target,
        dissolve: !changeScene,
        startAngle:
          param3 >= 0
            ? normalizeAngle(param3)
            : isPanoScene && !goBack
              ? center
              : undefined,
        ...(goBack ? { mode: 'goBack' } : {}),
      };
      break;
    }
    case 'Rotate': {
      const { minValue, maxValue, value } = gamestates.byId(param1);
      const range = param3 - param2;
      if (range <= 0 || maxValue <= minValue) break;
      const centerX = (hotspot.rectRight + hotspot.rectLeft) / 2;
      const centerY = (hotspot.rectBottom + hotspot.rectTop) / 2;
      let angle =
        (Math.atan2(
          currentPosition.left - centerX,
          centerY - currentPosition.top,
        ) *
          180) /
          Math.PI -
        param2;
      while (angle < 0) angle += 360;
      if (angle > range) angle = 360 - angle > angle - param3 ? range : 0;
      const currentAngle = (range * (value - minValue)) / (maxValue - minValue);
      if (Math.abs(angle - currentAngle) < 90) {
        set(
          param1,
          Math.floor(minValue + ((maxValue - minValue) * angle) / range + 0.5),
        );
      }
      break;
    }
    case 'IncrementState': {
      const { minValue, maxValue, stateWraps, value } = gamestates.byId(param1);
      set(
        param1,
        value >= maxValue ? (stateWraps ? minValue : maxValue) : value + 1,
      );
      break;
    }
    case 'DecrementState': {
      const { minValue, maxValue, stateWraps, value } = gamestates.byId(param1);
      set(
        param1,
        value <= minValue ? (stateWraps ? maxValue : minValue) : value - 1,
      );
      break;
    }
    case 'SetStateTo':
      set(param1, param2);
      break;
    case 'ExchangeState':
      set(param1, gamestates.byId(param2).value);
      set(param2, gamestates.byId(param1).value);
      break;
    case 'CopyState':
      set(param1, gamestates.byId(param2).value);
      break;
    case 'TwoAxisSlider': {
      const least = gamestates.byId(param2);
      const most = gamestates.byId(param3);
      set(param1, (least.maxValue + 1) * most.value + least.value);
      break;
    }
    case 'VertSlider':
    case 'HorizSlider': {
      const vertical = actionType === 'VertSlider';
      const span = vertical
        ? hotspot.rectBottom - hotspot.rectTop
        : hotspot.rectRight - hotspot.rectLeft;
      if (span === 0) break;
      const axis = vertical ? 'top' : 'left';
      const ratio = (currentPosition[axis] - startingPosition[axis]) / span;
      const { minValue, maxValue, stateWraps, value } = gamestates.byId(param1);
      const range = maxValue - minValue;
      // CHotSpot subtracts half a step before truncating toward zero, including
      // for reverse travel. Press values can be outside the slider's range.
      const delta = Math.trunc((param2 || range) * ratio - 0.5);
      let next = (oldValue ?? value) + delta;
      if (!stateWraps || range <= 0)
        next = Math.min(maxValue, Math.max(minValue, next));
      else if (next < minValue) next += range;
      else if (next > maxValue) next -= range;
      set(param1, next);
      break;
    }
    case 'DoGameAction': {
      if (param1 === 1) result.gameCommand = 'newGame';
      else if (param1 === 2) result.gameCommand = 'saveGame';
      else if (param1 === 3) result.gameCommand = 'openGame';
      else if (param1 === 4)
        result.sceneTransition = { sceneId: 895065, dissolve: true };
      else if (param1 >= 5 && param1 <= 8) set(102, 8 - param1);
      else if (param1 >= 9 && param1 <= 11) set(103, param1 - 9);
      else if (param1 === 12) set(101, transitionsEnabled ? 0 : 1);
      else if (param1 === 13) set(104, gamestates.byId(104).value ? 0 : 1);
      else if (param1 === 14) result.gameCommand = 'quit';
      break;
    }
    case 'ChangeCursor':
    case 'NoAction':
      break;
    default: {
      const script = getScript(hotspot.type);
      if (script) {
        return script.execute(
          hotspot,
          gamestates,
          params.scripts ?? {
            state: createScriptState(),
            mouseIsDown: false,
          },
        );
      }
      result.allDone = false;
    }
  }
  return result;
}
