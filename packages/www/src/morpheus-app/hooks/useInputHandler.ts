import {
  PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Hotspot, Scene } from 'morpheus/casts/types';
import type { SceneTransitionRequest } from 'morpheus/scene/types';
import {
  authoredPosition,
  dragPanorama,
  edgePanVelocity,
  type NormalizedPoint,
  type PanoramaView,
} from 'morpheus/scene/panoramaCoordinates';
import {
  useAppDispatch,
  useAppSelector,
  useAppStore,
} from '@/morpheus-app/store/hooks';
import {
  selectGamestatesAccessor,
  updateGamestate,
  type GamestatesAccessor,
} from '@/morpheus-app/store/slices/gamestateSlice';
import type { RootState } from '@/morpheus-app/store/store';
import {
  setRotation,
  selectRotation,
} from '@/morpheus-app/store/slices/rotationSlice';
import {
  type GameCommand,
  type HotspotActionResult,
  type Position,
} from '@/morpheus-app/hotspot/handleHotspotAction';
import { createScriptState } from '@/morpheus-app/hotspot/scripts';
import { newSequence } from '@/morpheus-app/hotspot/scripts/drums';
import {
  getActiveHotspots,
  getHotspotCandidates,
} from '@/morpheus-app/hotspot/hotspotEligibility';
import { isContinuousControl } from '@/morpheus-app/hotspot/continuousControls';
import {
  newPointerInteraction,
  qualifiesAsClick,
  resolvePointerActions,
  resolveSceneActivation,
} from '@/morpheus-app/hotspot/pointerActions';
import {
  executeHarnessHotspotClick,
  type HarnessClickResult,
} from '@/morpheus-app/hotspot/harnessClick';
import {
  carriedItem,
  cursorPath,
  resolveCursor,
  resolveTouchCursor,
} from '@/morpheus-app/hotspot/handlers';
import { clickAt } from '../hotspot/clickTargets';
import type { TouchActions } from '../components/TouchControls';
import type { ClickHotspotMatchedHotspot } from '@/lib/game-control-protocol';

interface CursorState {
  top: number;
  left: number;
  image: HTMLImageElement | undefined;
}

interface PointerHandlers {
  onPointerUp: (e: PointerEvent<HTMLCanvasElement>) => void;
  onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLCanvasElement>) => void;
  onPointerLeave: (e: PointerEvent<HTMLCanvasElement>) => void;
}

export type HarnessClickHandler = (
  hotspot: ClickHotspotMatchedHotspot,
) => HarnessClickResult;

export type InputController = {
  cancelGesture: () => boolean;
};

type InputReturn = [
  CursorState,
  PointerHandlers,
  HarnessClickHandler,
  InputController,
  TouchActions,
];

const cursorCache = new Map<number, Promise<HTMLImageElement | null>>();

function loadCursorImage(cursorId: number): Promise<HTMLImageElement | null> {
  if (cursorId === 0) {
    return Promise.resolve(null);
  }

  const cached = cursorCache.get(cursorId);
  if (cached) {
    return cached;
  }

  const url = cursorPath(cursorId);
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });

  cursorCache.set(cursorId, promise);
  return promise;
}

export function clientPointToStagePoint(params: {
  clientX: number;
  clientY: number;
  stageLeft: number;
  stageTop: number;
}): { top: number; left: number } {
  const { clientX, clientY, stageLeft, stageTop } = params;
  return {
    top: clientY - stageTop,
    left: clientX - stageLeft,
  };
}

function pointerEventToStagePoint(event: PointerEvent<HTMLCanvasElement>): {
  top: number;
  left: number;
} {
  const stageBounds = event.currentTarget.getBoundingClientRect();
  return clientPointToStagePoint({
    clientX: event.clientX,
    clientY: event.clientY,
    stageLeft: stageBounds.left,
    stageTop: stageBounds.top,
  });
}

export interface PointerState {
  screenX: number;
  screenY: number;
  isDown: boolean;
  downTime: number;
  startScreenX: number;
  startScreenY: number;
  startGameX: number;
  startGameY: number;
}

export function finishPointerInteraction(pointer: PointerState): PointerState {
  return {
    ...pointer,
    isDown: false,
    startScreenX: 0,
    startScreenY: 0,
    startGameX: 0,
    startGameY: 0,
  };
}

export function resolvePointerSuppression(
  suppressedPointerId: number | null,
  pointerId: number,
  event: 'down' | 'move' | 'up' | 'cancel',
  buttons: number,
): { shouldIgnore: boolean; suppressedPointerId: number | null } {
  if (suppressedPointerId === null) {
    return { shouldIgnore: false, suppressedPointerId: null };
  }

  if (
    pointerId === suppressedPointerId &&
    (event === 'down' || (event === 'move' && buttons === 0))
  ) {
    // A pointer cannot emit another down until its prior press has ended. This
    // also recovers when the release happened outside the canvas. A move with
    // no buttons held proves the old press ended, without requiring a click.
    return { shouldIgnore: false, suppressedPointerId: null };
  }

  if (
    pointerId === suppressedPointerId &&
    (event === 'up' || event === 'cancel')
  ) {
    return { shouldIgnore: true, suppressedPointerId: null };
  }

  return { shouldIgnore: true, suppressedPointerId };
}

export function createLiveGamestatesReader(
  getState: () => RootState,
): () => GamestatesAccessor {
  return () => selectGamestatesAccessor(getState());
}

export function isPointerDragHotspot(hotspot: Hotspot): boolean {
  return isContinuousControl(hotspot);
}

export function isDirectPointerActionHotspot(hotspot: Hotspot): boolean {
  return !isContinuousControl(hotspot);
}

type CanvasPointer = PointerEvent<HTMLCanvasElement>;
type PointerCapture = {
  pointerId: number;
  target: HTMLCanvasElement;
  start: NormalizedPoint;
  rotation: PanoramaView;
  edgeOffset: number;
  lastTime: number;
  moved: boolean;
};

export function useInputHandler({
  scene,
  gamestates,
  isPanoScene,
  screenWidth,
  screenHeight,
  inputEnabled = true,
  touchControls = false,
  onTransition,
  onActionSettled,
  onGameCommand,
  onPlayFrame,
  skipSceneEntryGeneration = null,
}: {
  scene: Scene;
  gamestates: GamestatesAccessor;
  isPanoScene: boolean;
  screenWidth: number;
  screenHeight: number;
  inputEnabled?: boolean;
  touchControls?: boolean;
  onTransition?: (transition: SceneTransitionRequest) => Promise<boolean>;
  onActionSettled?: () => void;
  onGameCommand?: (command: GameCommand) => void;
  onPlayFrame: (castId: number, frame: number) => void;
  skipSceneEntryGeneration?: number | null;
}): InputReturn {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const rotation = useAppSelector(selectRotation);
  const activation = useAppSelector((state) => state.scene.activation);
  const generation = useAppSelector(
    (state) => state.livingSaves.runtimeGeneration,
  );
  const hotspots = useMemo(() => getHotspotCandidates(scene), [scene]);
  const live = useMemo(
    () => createLiveGamestatesReader(store.getState),
    [store],
  );
  const [cursor, setCursor] = useState<HTMLImageElement>();
  const [pointer, setPointer] = useState<PointerState>({
    screenX: 0,
    screenY: 0,
    isDown: false,
    downTime: 0,
    startScreenX: 0,
    startScreenY: 0,
    startGameX: 0,
    startGameY: 0,
  });
  const pointerRef = useRef(pointer);
  const captureRef = useRef<PointerCapture | null>(null);
  const suppressed = useRef<number | null>(null);
  const logicalPosition = useRef<Position | null>(null);
  const interaction = useRef(newPointerInteraction());
  const scripts = useRef(createScriptState());
  const edgeFrame = useRef<number | null>(null);
  const pending = useRef(false);
  const changed = useRef(false);
  const processedActivation = useRef<number | null>(null);
  const previousGeneration = useRef(generation);
  const skippedGeneration = useRef<number | null>(null);
  const lastPointerType = useRef('');
  const lastTouch = useRef<Position | null>(null);

  const normalize = useCallback(
    (x: number, y: number) => ({
      x: x / Math.max(1, screenWidth),
      y: y / Math.max(1, screenHeight),
    }),
    [screenWidth, screenHeight],
  );

  const publishPointer = useCallback((next: PointerState) => {
    pointerRef.current = next;
    setPointer(next);
  }, []);

  const release = useCallback(
    (suppress: boolean) => {
      if (edgeFrame.current !== null) cancelAnimationFrame(edgeFrame.current);
      edgeFrame.current = null;
      const capture = captureRef.current;
      captureRef.current = null;
      interaction.current.capture = null;
      if (!capture) return;
      if (suppress && pointerRef.current.isDown)
        suppressed.current = capture.pointerId;
      if (capture.target.hasPointerCapture(capture.pointerId)) {
        capture.target.releasePointerCapture(capture.pointerId);
      }
      publishPointer(finishPointerInteraction(pointerRef.current));
    },
    [publishPointer],
  );

  const context = useCallback(
    (mouseIsDown: boolean) => {
      const { previousSceneId, helpReturnSceneId } = store.getState().scene;
      return {
        isPanoScene,
        transitionsEnabled: live().byId(101).value !== 0,
        previousSceneId: previousSceneId ?? undefined,
        helpReturnSceneId: helpReturnSceneId ?? undefined,
        scripts: { state: scripts.current, mouseIsDown },
      };
    },
    [isPanoScene, live, store],
  );

  const currentPosition = authoredPosition(
    normalize(pointer.screenX, pointer.screenY),
    isPanoScene ? rotation : undefined,
  );
  const cursorContext = { ...context(false), hotspots, gamestates };
  const captured = interaction.current.capture?.hotspots;
  const cursorIndex = resolveCursor(
    cursorContext,
    currentPosition,
    captured,
  ).id;
  useEffect(() => {
    let current = true;
    void loadCursorImage(cursorIndex).then((img) => {
      if (current) setCursor(img ?? undefined);
    });
    return () => {
      current = false;
    };
  }, [cursorIndex]);

  const settle = useCallback(() => {
    if (changed.current && !pending.current && !captureRef.current) {
      changed.current = false;
      onActionSettled?.();
    }
  }, [onActionSettled]);

  const apply = useCallback(
    (results: HotspotActionResult[]) => {
      for (const result of results) {
        if (pending.current || store.getState().scene.activation !== activation)
          return;
        for (const update of result.gamestateUpdates) {
          dispatch(updateGamestate(update));
          changed.current = true;
        }
        if (result.playFrame)
          onPlayFrame(result.playFrame.castId, result.playFrame.frame);
        if (result.gameCommand) {
          release(true);
          onGameCommand?.(result.gameCommand);
          break;
        }
        if (result.sceneTransition && onTransition) {
          pending.current = true;
          release(true);
          const reject = () => {
            if (store.getState().scene.activation !== activation) return;
            pending.current = false;
            settle();
          };
          void onTransition({
            ...result.sceneTransition,
            sweep: result.preTransitionRotation,
          }).then(
            (accepted) => {
              if (!accepted) reject();
            },
            (error) => {
              console.error('Scene transition failed', error);
              reject();
            },
          );
          break;
        }
      }
      settle();
    },
    [
      activation,
      dispatch,
      onGameCommand,
      onPlayFrame,
      onTransition,
      release,
      settle,
      store,
    ],
  );

  const process = useCallback(
    (
      event: 'down' | 'move' | 'up' | 'leave',
      position: Position,
      click = false,
    ) => {
      if (pending.current) return;
      const pointer = pointerRef.current;
      logicalPosition.current = event === 'leave' ? null : position;
      if (lastPointerType.current === 'touch') lastTouch.current = position;
      const { results } = resolvePointerActions({
        ...context(event !== 'up' && pointer.isDown),
        hotspots,
        gamestates: live(),
        interaction: interaction.current,
        event,
        currentPosition: position,
        startingPosition: { top: pointer.startGameY, left: pointer.startGameX },
        click,
      });
      apply(results);
    },
    [apply, context, hotspots, live],
  );

  // Reconcile a stationary pointer before entry actions and immediate still
  // completions. An activation, not a scene number, owns this lifecycle.
  useLayoutEffect(() => {
    if (processedActivation.current === activation) return;
    processedActivation.current = activation;
    lastTouch.current = null;
    release(true);
    interaction.current = newPointerInteraction();
    pending.current = false;
    changed.current = false;
    if (previousGeneration.current !== generation) {
      previousGeneration.current = generation;
      scripts.current = createScriptState();
      logicalPosition.current = null;
    }
    const skipSceneEnter =
      skipSceneEntryGeneration !== null &&
      skippedGeneration.current !== skipSceneEntryGeneration;
    skippedGeneration.current = skipSceneEntryGeneration;
    apply(
      resolveSceneActivation({
        ...context(false),
        hotspots,
        gamestates: live(),
        skipSceneEnter,
        interaction: interaction.current,
        position: logicalPosition.current,
      }),
    );
  }, [
    activation,
    apply,
    context,
    generation,
    hotspots,
    live,
    release,
    skipSceneEntryGeneration,
  ]);

  const clickHotspot = useCallback(
    (hotspot: ClickHotspotMatchedHotspot) => {
      const result = executeHarnessHotspotClick({
        ...context(false),
        scene,
        gamestates: live(),
        hotspot,
      });
      if (result.outcome === 'applied') {
        logicalPosition.current = result.clickPosition;
        apply(result.actions);
      }
      return result;
    },
    [apply, context, live, scene],
  );

  const project = useCallback(
    (point: NormalizedPoint) => {
      const capture = captureRef.current;
      if (!isPanoScene) return authoredPosition(point);
      if (!capture || interaction.current.capture) {
        return authoredPosition(point, store.getState().rotation.current);
      }
      const next = dragPanorama(
        capture.rotation,
        capture.start,
        point,
        capture.edgeOffset,
      );
      const previous = store.getState().rotation.current;
      if (next.yaw3600 !== previous.yaw3600 || next.pitch !== previous.pitch) {
        dispatch(setRotation(next));
        changed.current = true;
      }
      return authoredPosition(point, next);
    },
    [dispatch, isPanoScene, store],
  );

  const pan = useCallback(
    function advance(time: number) {
      edgeFrame.current = null;
      const capture = captureRef.current;
      if (!capture || pending.current || interaction.current.capture) return;
      const pointer = pointerRef.current;
      const point = normalize(pointer.screenX, pointer.screenY);
      const velocity = edgePanVelocity(point.x);
      const elapsed = Math.max(0, Math.min(100, time - capture.lastTime));
      capture.lastTime = time;
      if (velocity !== 0 && elapsed > 0) {
        // Sample the path even on slow frames so narrow MouseEnter triggers
        // cannot be skipped between displayed frames.
        const delta = (velocity * elapsed) / 1000;
        const steps = Math.ceil(Math.abs(delta) / 20);
        for (let step = 0; step < steps; step += 1) {
          capture.edgeOffset += delta / steps;
          if (Math.abs(capture.edgeOffset) > 10) capture.moved = true;
          process('move', project(point));
          if (captureRef.current !== capture) return;
        }
      }
      edgeFrame.current = requestAnimationFrame(advance);
    },
    [normalize, process, project],
  );

  const accepts = (
    event: CanvasPointer,
    kind: 'down' | 'move' | 'up' | 'cancel',
  ) => {
    event.preventDefault();
    // A new primary contact may have a different ID after a touch release
    // landed on the transition cover.
    if (kind === 'down' && event.isPrimary && !captureRef.current)
      suppressed.current = null;
    const suppression = resolvePointerSuppression(
      suppressed.current,
      event.pointerId,
      kind,
      event.buttons,
    );
    suppressed.current = suppression.suppressedPointerId;
    if (
      suppression.shouldIgnore ||
      !inputEnabled ||
      pending.current ||
      !event.isPrimary
    )
      return false;
    if (store.getState().scene.activation !== activation) return false;
    const capture = captureRef.current;
    if (kind === 'down') return !capture && event.button === 0;
    return capture ? capture.pointerId === event.pointerId : kind === 'move';
  };

  const onPointerDown = (event: CanvasPointer) => {
    if (!accepts(event, 'down')) return;
    lastPointerType.current = event.pointerType;
    const { left, top } = pointerEventToStagePoint(event);
    const start = normalize(left, top);
    const position = project(start);
    const now = performance.now();
    captureRef.current = {
      pointerId: event.pointerId,
      target: event.currentTarget,
      start,
      rotation: store.getState().rotation.current,
      edgeOffset: 0,
      lastTime: now,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    publishPointer({
      screenX: left,
      screenY: top,
      isDown: true,
      downTime: now,
      startScreenX: left,
      startScreenY: top,
      startGameX: position.left,
      startGameY: position.top,
    });
    process('down', position);
    if (isPanoScene && captureRef.current && !interaction.current.capture) {
      edgeFrame.current = requestAnimationFrame(pan);
    }
  };

  const onPointerMove = (event: CanvasPointer) => {
    if (!accepts(event, 'move')) return;
    lastPointerType.current = event.pointerType;
    const { left, top } = pointerEventToStagePoint(event);
    const previous = pointerRef.current;
    if (
      captureRef.current &&
      Math.hypot(left - previous.startScreenX, top - previous.startScreenY) >=
        10
    ) {
      captureRef.current.moved = true;
    }
    publishPointer({ ...previous, screenX: left, screenY: top });
    process('move', project(normalize(left, top)));
  };

  const onPointerUp = (event: CanvasPointer) => {
    if (!accepts(event, 'up')) return;
    const { left, top } = pointerEventToStagePoint(event);
    const previous = pointerRef.current;
    const position = project(normalize(left, top));
    const distance = Math.hypot(
      left - previous.startScreenX,
      top - previous.startScreenY,
    );
    const click =
      !(isPanoScene && captureRef.current?.moved) &&
      qualifiesAsClick(
        performance.now() - previous.downTime,
        distance,
        event.pointerType,
        isPanoScene,
      );
    publishPointer({ ...previous, screenX: left, screenY: top, isDown: false });
    process('up', position, click);
    release(false);
    settle();
  };

  const cancelGesture = useCallback(() => {
    const capture = captureRef.current;
    if (capture && interaction.current.capture && !pending.current) {
      const pointer = pointerRef.current;
      process('up', project(normalize(pointer.screenX, pointer.screenY)));
    }
    release(false);
    scripts.current.drumSequence = newSequence();
    interaction.current = newPointerInteraction();
    logicalPosition.current = null;
    lastTouch.current = null;
    settle();
    return !!capture;
  }, [normalize, process, project, release, settle]);

  useLayoutEffect(() => {
    if (!inputEnabled && captureRef.current) release(true);
  }, [inputEnabled, release]);
  useEffect(() => {
    const blur = () => {
      cancelGesture();
    };
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('blur', blur);
    };
  }, [cancelGesture]);
  useEffect(
    () => () => {
      if (edgeFrame.current !== null) cancelAnimationFrame(edgeFrame.current);
      const capture = captureRef.current;
      if (capture?.target.hasPointerCapture(capture.pointerId)) {
        capture.target.releasePointerCapture(capture.pointerId);
      }
    },
    [],
  );

  const onPointerCancel = (event: CanvasPointer) => {
    if (accepts(event, 'cancel')) cancelGesture();
  };
  const onPointerLeave = (event: CanvasPointer) => {
    if (!inputEnabled || captureRef.current || event.pointerType === 'touch')
      return;
    const { left, top } = pointerEventToStagePoint(event);
    publishPointer({ ...pointerRef.current, screenX: left, screenY: top });
    process('leave', project(normalize(left, top)));
  };
  const controller = useMemo(() => ({ cancelGesture }), [cancelGesture]);
  const touch: TouchActions = {};
  if (touchControls && inputEnabled && !pending.current) {
    const projection = resolveTouchCursor(
      cursorContext,
      processedActivation.current === activation ? lastTouch.current : null,
      captured,
    );
    touch.carried = carriedItem(getActiveHotspots(hotspots, gamestates));
    if (projection) {
      touch.cursor = { id: projection.id };
      if (projection.action && !pointer.isDown) {
        touch.cursor.activate = () => {
          if (
            captureRef.current ||
            pending.current ||
            store.getState().scene.activation !== activation
          )
            return;
          const current = { ...context(false), hotspots, gamestates: live() };
          const target = resolveTouchCursor(current, lastTouch.current);
          if (target?.action && target.id === projection.id) {
            apply(clickAt(current, target.action).results);
          }
        };
      }
    }
  }
  return [
    {
      image: lastPointerType.current === 'mouse' ? cursor : undefined,
      top: pointer.screenY,
      left: pointer.screenX,
    },
    {
      onPointerUp,
      onPointerDown,
      onPointerMove,
      onPointerCancel,
      onPointerLeave,
    },
    clickHotspot,
    controller,
    touch,
  ];
}
