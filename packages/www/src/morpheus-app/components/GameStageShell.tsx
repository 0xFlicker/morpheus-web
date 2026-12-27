'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
} from 'react';
import type {
  MovieCast,
  Scene,
} from '@soapbubble/morpheus-client/morpheus/casts/types';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { isCastActive } from '@soapbubble/morpheus-client';
import {
  MediaRetryContext,
  useStageRetries,
} from 'morpheus/casts/hooks/useMediaRetry';
import styles from './game-menu.module.css';
import { LoadingIndicator } from './LoadingIndicator';
import { isVisualSpecialCast } from 'morpheus/casts/matchers';
import {
  resolveDiscoveryObservation,
  DISCOVERY_ENDING_SCENE_IDS,
} from '@/lib/discovery';
import type { SceneTransitionRequest } from 'morpheus/scene/types';
import { authoredPanoramaAngleToRendererYaw } from 'morpheus/scene/panoramaCoordinates';
import {
  rotateBeforeTransition,
  sceneExitUpdates,
  stillCompletion,
} from './stageTransition';
import type { GameCommand } from '../hotspot/handleHotspotAction';
import { isNavigableSceneTarget } from 'morpheus/scene/transitionTarget';

import InteractiveStage, {
  type StageInputController,
} from '@/morpheus-app/components/InteractiveStage';
import { DiscoverySummary } from '@/morpheus-app/cloud/CloudPlayerDetails';
import { selectSoundVolume } from '../runtime/playerPreferences';
import { GameMenu } from '@/morpheus-app/components/GameMenu';
import { LivingSaveSlotManager } from '@/morpheus-app/components/save-slots/LivingSaveSlotManager';
import useResponsiveSize from '@/morpheus-app/hooks/useResponsiveSize';
import useGameControl, {
  HotspotState,
} from '@/morpheus-app/hooks/useGameControl';
import type { HarnessClickHandler } from '@/morpheus-app/hooks/useInputHandler';
import type {
  ClickHotspotRequest,
  ClickHotspotResult,
} from '@/lib/game-control-protocol';
import {
  useAppDispatch,
  useAppSelector,
  useAppStore,
} from '@/morpheus-app/store/hooks';
import { useOptionalLivingSaveCoordinator } from '@/morpheus-app/store/LivingSaveCoordinatorContext';
import type { AppDispatch } from '@/morpheus-app/store/store';
import {
  selectGamestatesAccessor,
  updateGamestate,
} from '@/morpheus-app/store/slices/gamestateSlice';
import { detachLivingSaveRuntime } from '@/morpheus-app/store/actions';
import {
  activateScene,
  scenePrefetched,
  selectActiveSceneId,
  selectSceneById,
  selectStageScenes,
} from '@/morpheus-app/store/slices/sceneSlice';
import {
  clearRotationSeed,
  seedRotationFromTransition,
  selectRotation,
  selectRotationSeeded,
  setRotation,
} from '@/morpheus-app/store/slices/rotationSlice';
import { selectLivingSaves } from '@/morpheus-app/store/slices/livingSavesSlice';
import { useLivingSaveCheckpoint } from '@/morpheus-app/store/LivingSaveCheckpointContext';
import {
  closeGameMenu,
  openGameMenu,
  showGameMenuSaveSlots,
  selectGameMenu,
} from '@/morpheus-app/store/slices/gameMenuSlice';
import type { LivingSaveSlotSummary } from '@/morpheus-app/store/slices/livingSavesSlice';
import { summarizeHotspot } from '@/lib/game-control-protocol';
import { getHotspotCandidates } from '@/morpheus-app/hotspot/hotspotEligibility';
import type { ScenePresentationRequest } from 'morpheus/casts/presentation';
import { captureStageFrame } from '@/morpheus-app/capture/captureStageFrame';
import { useRuntimePolicy } from '@/morpheus-app/runtime/RuntimeProvider';

import '@/morpheus-app/runtime';

type PendingTransition = {
  token: number;
  sceneId: number;
  scene: Scene;
  dissolve: boolean;
  startAngle?: number;
  detachRuntime: boolean;
  runtimeGeneration: number;
  checkpointOnReady: boolean;
};

type PresentingTransition = ScenePresentationRequest & {
  checkpointOnReady?: boolean;
  dissolve: boolean;
  runtimeGeneration: number;
};

const DISSOLVE_DURATION_MS = 600;
const PRESENTATION_TIMEOUT_MS = 5000;

export type GameStageShellProps = {
  mcpSessionName: string | null;
  onCurrentSceneChange?: (sceneId: number) => void;
  onReturnToTitle?: () => void;
  sizing?: 'viewport' | 'container';
  volume?: number;
};

export const GameStageShell = ({
  mcpSessionName,
  onCurrentSceneChange,
  onReturnToTitle,
  sizing = 'viewport',
  volume = 1,
}: GameStageShellProps) => {
  const store = useAppStore();
  const activation = useAppSelector((state) => state.scene.activation);
  const policy = useRuntimePolicy();
  const media = useStageRetries();
  const livingSaveCoordinator = useOptionalLivingSaveCoordinator();
  const checkpointCoordinator = useLivingSaveCheckpoint();

  const soundVolume = useAppSelector(selectSoundVolume);
  const gamestates = useAppSelector(selectGamestatesAccessor);
  const livingSaves = useAppSelector(selectLivingSaves);
  const gameMenu = useAppSelector(selectGameMenu);
  const stageInputControllerRef = useRef<StageInputController | null>(null);
  const runtimeGenerationRef = useRef(livingSaves.runtimeGeneration);

  const stageRootRef = useRef<HTMLDivElement>(null);
  const { width, height, left, top, touchControls } = useResponsiveSize(
    sizing === 'container' ? stageRootRef : undefined,
    policy.mode !== 'tooling',
  );
  const dispatch: AppDispatch = useAppDispatch();

  const rotation = useAppSelector(selectRotation);
  const rotationSeeded = useAppSelector(selectRotationSeeded);
  const stageScenes = useAppSelector(selectStageScenes);
  const activeSceneId = useAppSelector(selectActiveSceneId);
  const activeScene =
    useAppSelector((state) =>
      activeSceneId ? selectSceneById(state, activeSceneId) : undefined,
    ) ?? stageScenes[0];
  const activeSceneIdRef = useRef<number | null>(activeSceneId ?? null);
  useEffect(() => {
    activeSceneIdRef.current = activeSceneId ?? null;
  }, [activeSceneId]);
  const harnessClickRef = useRef<HarnessClickHandler | null>(null);

  // Clear the rotation seed after it has been applied once.
  useEffect(() => {
    if (rotationSeeded) {
      dispatch(clearRotationSeed());
    }
  }, [dispatch, rotationSeeded]);

  const hotspots = useMemo((): HotspotState[] => {
    if (!activeScene) return [];
    return getHotspotCandidates(activeScene).map(summarizeHotspot);
  }, [activeScene]);

  const [pendingTransition, setPendingTransition] =
    useState<PendingTransition | null>(null);
  const [presentingTransition, setPresentingTransition] =
    useState<PresentingTransition | null>(null);
  const presentingTransitionRef = useRef<PresentingTransition | null>(null);
  const [transitionActive, setTransitionActive] = useState(false);
  const transitionInProgressRef = useRef(false);
  const transitionTokenRef = useRef(0);
  const committedTransitionSceneIdRef = useRef<number | null>(null);
  const queuedTransitionRef = useRef<{
    activation: number;
    request: SceneTransitionRequest;
  } | null>(null);
  const lastPushedSceneIdRef = useRef<number | null>(null);
  const stageCaptureSourceRef = useRef<HTMLDivElement>(null);
  const dissolveOverlayRef = useRef<HTMLCanvasElement>(null);
  const dissolveFrameRef = useRef<number | null>(null);
  const dissolveCleanupRef = useRef<number | null>(null);
  // A replacement slot invalidates source sweeps, pending loads, queued
  // completions and dissolve callbacks, even if the new scene ID is identical.
  useLayoutEffect(() => {
    if (runtimeGenerationRef.current === livingSaves.runtimeGeneration) return;
    runtimeGenerationRef.current = livingSaves.runtimeGeneration;
    ++transitionTokenRef.current;
    transitionInProgressRef.current = false;
    committedTransitionSceneIdRef.current = null;
    queuedTransitionRef.current = null;
    presentingTransitionRef.current = null;
    setPendingTransition(null);
    setPresentingTransition(null);
    setTransitionActive(false);
    if (dissolveFrameRef.current !== null)
      cancelAnimationFrame(dissolveFrameRef.current);
    if (dissolveCleanupRef.current !== null)
      clearTimeout(dissolveCleanupRef.current);
    const overlay = dissolveOverlayRef.current;
    if (overlay) {
      overlay.dataset.transitionState = 'idle';
      overlay.style.transition = 'none';
      overlay.style.opacity = '0';
      overlay.style.pointerEvents = 'none';
    }
  }, [livingSaves.runtimeGeneration]);
  const [visiblePresentation, setVisiblePresentation] = useState<{
    sceneId: number;
    generation: number;
    token: number;
    assets: string[];
  } | null>(null);
  const presentationKeyRef = useRef('');
  const visibleCasts = useMemo(
    () =>
      activeScene && gamestates
        ? activeScene.casts
            .filter(
              (cast): cast is MovieCast =>
                cast.__t === 'PanoCast' || isVisualSpecialCast(cast),
            )
            .filter((cast) => isCastActive({ cast, gamestates }))
            .filter((cast) => !!cast.fileName)
        : [],
    [activeScene, gamestates],
  );
  const visibleAssets = useMemo(
    () => visibleCasts.map((cast) => cast.fileName),
    [visibleCasts],
  );
  const presentationKey = JSON.stringify([
    activation,
    activeSceneId,
    livingSaves.runtimeGeneration,
    visibleCasts.map((cast) => cast.castId),
  ]);
  // A resumed scene (and a changed conditional cast) needs fresh compositor evidence too.
  useEffect(() => {
    if (
      !activeSceneId ||
      transitionInProgressRef.current ||
      pendingTransition ||
      presentingTransition ||
      transitionActive ||
      presentationKeyRef.current === presentationKey
    )
      return;
    presentationKeyRef.current = presentationKey;
    const request = {
      sceneId: activeSceneId,
      token: ++transitionTokenRef.current,
      dissolve: false,
      runtimeGeneration: livingSaves.runtimeGeneration,
    };
    presentingTransitionRef.current = request;
    setPresentingTransition(request);
  }, [
    activeSceneId,
    livingSaves.runtimeGeneration,
    pendingTransition,
    presentingTransition,
    presentationKey,
    transitionActive,
  ]);

  useEffect(() => {
    let frame: number | null = null;
    let secondFrame: number | null = null;
    let cancelled = false;
    const isGameExposed = () => {
      const stage = stageCaptureSourceRef.current;
      if (!stage) return false;
      const bounds = stage.getBoundingClientRect();
      const foreground = document.elementFromPoint(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
      );
      return foreground !== null && stage.contains(foreground);
    };
    const observe = () => {
      if (
        policy.persistence !== 'living-save' ||
        document.visibilityState !== 'visible' ||
        gameMenu.open ||
        transitionActive ||
        pendingTransition ||
        presentingTransition ||
        !visiblePresentation ||
        visiblePresentation.sceneId !== activeSceneId ||
        visiblePresentation.generation !== livingSaves.runtimeGeneration ||
        visiblePresentation.token !== transitionTokenRef.current ||
        !livingSaves.runtimeSlotId
      )
        return;
      // Wait for uncovered gameplay to reach the compositor, including menu dismissal.
      frame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => {
          if (
            cancelled ||
            visiblePresentation.token !== transitionTokenRef.current ||
            document.visibilityState !== 'visible' ||
            !isGameExposed() ||
            visiblePresentation.assets.length === 0
          )
            return;
          const unitIds = resolveDiscoveryObservation(
            visiblePresentation.sceneId,
            visiblePresentation.assets,
          );
          if (
            unitIds.length === 0 &&
            !DISCOVERY_ENDING_SCENE_IDS.some(
              (id) => id === visiblePresentation.sceneId,
            )
          )
            return;
          void checkpointCoordinator?.requestCheckpoint(
            visiblePresentation.generation,
            {
              sceneId: visiblePresentation.sceneId,
              unitIds,
            },
          );
        });
      });
    };
    observe();
    document.addEventListener('visibilitychange', observe);
    document.addEventListener('focusin', observe);
    window.addEventListener('focus', observe);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', observe);
      document.removeEventListener('focusin', observe);
      window.removeEventListener('focus', observe);
      if (frame !== null) cancelAnimationFrame(frame);
      if (secondFrame !== null) cancelAnimationFrame(secondFrame);
    };
  }, [
    activeSceneId,
    checkpointCoordinator,
    gameMenu.open,
    livingSaves.runtimeGeneration,
    livingSaves.runtimeSlotId,
    pendingTransition,
    presentingTransition,
    transitionActive,
    visiblePresentation,
    policy.persistence,
  ]);

  useEffect(
    () => () => {
      if (dissolveFrameRef.current !== null) {
        window.cancelAnimationFrame(dissolveFrameRef.current);
      }
      if (dissolveCleanupRef.current !== null) {
        window.clearTimeout(dissolveCleanupRef.current);
      }
    },
    [],
  );

  const pendingScenes = useMemo(() => {
    return pendingTransition ? [pendingTransition.scene] : [];
  }, [pendingTransition]);

  const handleRotateTo = useCallback(
    (x: number, y: number) => {
      dispatch(setRotation({ yaw3600: x, pitch: y }));
    },
    [dispatch],
  );

  const handleHarnessClickReady = useCallback(
    (handler: HarnessClickHandler | null) => {
      harnessClickRef.current = handler;
    },
    [],
  );

  const handleInputControllerReady = useCallback(
    (controller: StageInputController | null) => {
      stageInputControllerRef.current = controller;
    },
    [],
  );

  const handleStableAction = useCallback(() => {
    void checkpointCoordinator?.requestCheckpoint(runtimeGenerationRef.current);
  }, [checkpointCoordinator]);

  const handleSlotSelection = useCallback(
    async (slot: LivingSaveSlotSummary) => {
      if (slot.state === 'empty') {
        dispatch(closeGameMenu());
        onReturnToTitle?.();
        return;
      }
      if (slot.state === 'unloadable' || livingSaveCoordinator === null) {
        return;
      }

      const outcome = await livingSaveCoordinator.restoreSlot(slot.slotId);
      if (outcome.ok) {
        dispatch(closeGameMenu());
      }
    },
    [dispatch, livingSaveCoordinator, onReturnToTitle],
  );

  const getState = useCallback(() => {
    const internalX =
      (authoredPanoramaAngleToRendererYaw(rotation.yaw3600) / 3600) * 3072;
    const offsetX = Math.floor((internalX % 3072) / 24) * 24;
    return {
      sceneId: activeScene?.sceneId ?? 0,
      rotation: {
        x: rotation.yaw3600,
        y: rotation.pitch,
        offsetX,
      },
      hotspots,
    };
  }, [activeScene?.sceneId, rotation, hotspots]);

  const handleSceneTransition = useCallback(
    async (
      request: SceneTransitionRequest & {
        checkpointOnReady?: boolean;
        detachRuntime?: boolean;
      },
    ): Promise<boolean> => {
      const {
        sceneId,
        dissolve,
        startAngle,
        sweep,
        sourceCastId,
        checkpointOnReady = true,
        detachRuntime = false,
      } = request;
      const live = store.getState();
      if (
        !activeScene ||
        !isNavigableSceneTarget(sceneId) ||
        live.scene.activation !== activation ||
        live.livingSaves.runtimeGeneration !== livingSaves.runtimeGeneration
      )
        return false;
      if (
        sourceCastId !== undefined &&
        !activeScene.casts.some(
          (cast) =>
            cast.castId === sourceCastId &&
            isCastActive({ cast, gamestates: selectGamestatesAccessor(live) }),
        )
      )
        return false;

      if (transitionInProgressRef.current) {
        // Entry and short clips can finish under the incoming cover. An
        // outgoing scene's late completion must never preempt that arrival.
        if (
          committedTransitionSceneIdRef.current !== activeScene.sceneId ||
          queuedTransitionRef.current ||
          detachRuntime
        )
          return false;
        queuedTransitionRef.current = { activation, request };
        return true;
      }

      const token = ++transitionTokenRef.current;
      const generation = live.livingSaves.runtimeGeneration;
      const current = () =>
        token === transitionTokenRef.current &&
        store.getState().livingSaves.runtimeGeneration === generation &&
        store.getState().scene.activation === activation;
      transitionInProgressRef.current = true;
      setTransitionActive(true);
      committedTransitionSceneIdRef.current = null;
      presentingTransitionRef.current = null;
      setPresentingTransition(null);
      let prepared = false;
      try {
        const targetScene = await fetchScene(sceneId);
        if (!current() || !targetScene) return false;
        if (sweep) {
          await rotateBeforeTransition(
            live.rotation.current,
            sweep,
            current,
            (view) => dispatch(setRotation(view)),
          );
          if (!current()) return false;
        }
        if (!detachRuntime) {
          for (const update of sceneExitUpdates(
            activeScene,
            selectGamestatesAccessor(store.getState()),
          )) {
            dispatch(updateGamestate(update));
          }
        }
        setPendingTransition({
          token,
          sceneId,
          scene: targetScene,
          dissolve,
          startAngle,
          detachRuntime,
          runtimeGeneration: generation,
          checkpointOnReady,
        });
        prepared = true;
        return true;
      } catch (error) {
        console.error(`Unable to prepare scene ${sceneId}`, error);
        return false;
      } finally {
        if (!prepared && current()) {
          transitionInProgressRef.current = false;
          setTransitionActive(false);
        }
      }
    },
    [activation, activeScene, dispatch, livingSaves.runtimeGeneration, store],
  );

  const handleGameCommand = useCallback(
    (command: GameCommand) => {
      if (command === 'newGame' || command === 'quit') {
        onReturnToTitle?.();
        return;
      }
      if (!policy.menus) return;
      if (command === 'saveGame') handleStableAction();
      dispatch(openGameMenu());
      dispatch(showGameMenuSaveSlots());
    },
    [dispatch, handleStableAction, onReturnToTitle, policy.menus],
  );

  const completedStills = useRef(new Set<number>());
  useLayoutEffect(() => {
    completedStills.current.clear();
  }, [activation]);
  useEffect(() => {
    if (transitionActive || transitionInProgressRef.current || !activeScene)
      return;
    const queued = queuedTransitionRef.current;
    if (queued) {
      queuedTransitionRef.current = null;
      if (queued.activation === activation) {
        void handleSceneTransition(queued.request);
        return;
      }
    }
    if (
      !visiblePresentation ||
      visiblePresentation.token !== transitionTokenRef.current ||
      visiblePresentation.sceneId !== activeScene.sceneId ||
      presentationKeyRef.current !== presentationKey
    )
      return;
    const next = stillCompletion(activeScene, gamestates);
    if (
      next?.sourceCastId === undefined ||
      completedStills.current.has(next.sourceCastId)
    )
      return;
    completedStills.current.add(next.sourceCastId);
    void handleSceneTransition(next);
  }, [
    activation,
    activeScene,
    gamestates,
    handleSceneTransition,
    presentationKey,
    transitionActive,
    visiblePresentation,
  ]);

  const reportCurrentScene = useCallback(
    (sceneId: number) => {
      if (lastPushedSceneIdRef.current === sceneId) {
        return;
      }
      lastPushedSceneIdRef.current = sceneId;
      onCurrentSceneChange?.(sceneId);
    },
    [onCurrentSceneChange],
  );

  const commitPendingTransition = useCallback(
    (transition: PendingTransition) => {
      if (transition.token !== transitionTokenRef.current) return;
      if (
        transition.runtimeGeneration !==
        store.getState().livingSaves.runtimeGeneration
      ) {
        setPendingTransition(null);
        transitionInProgressRef.current = false;
        setTransitionActive(false);
        return;
      }
      if (committedTransitionSceneIdRef.current === transition.sceneId) {
        return;
      }
      committedTransitionSceneIdRef.current = transition.sceneId;

      const overlay = dissolveOverlayRef.current;
      const source = stageCaptureSourceRef.current;
      const hasTransitionCover =
        overlay !== null &&
        source !== null &&
        captureStageFrame(source, overlay);

      if (hasTransitionCover && overlay) {
        if (dissolveFrameRef.current !== null) {
          window.cancelAnimationFrame(dissolveFrameRef.current);
          dissolveFrameRef.current = null;
        }
        if (dissolveCleanupRef.current !== null) {
          window.clearTimeout(dissolveCleanupRef.current);
          dissolveCleanupRef.current = null;
        }
        overlay.dataset.transitionState = 'covered';
        overlay.style.transition = 'none';
        overlay.style.opacity = '1';
        overlay.style.pointerEvents = 'auto';
      } else if (overlay) {
        if (dissolveFrameRef.current !== null) {
          window.cancelAnimationFrame(dissolveFrameRef.current);
          dissolveFrameRef.current = null;
        }
        if (dissolveCleanupRef.current !== null) {
          window.clearTimeout(dissolveCleanupRef.current);
          dissolveCleanupRef.current = null;
        }
        overlay.dataset.transitionState = 'idle';
        overlay.style.transition = 'none';
        overlay.style.opacity = '0';
        overlay.style.pointerEvents = 'none';
      }

      if (transition.detachRuntime) {
        runtimeGenerationRef.current += 1;
        dispatch(
          detachLivingSaveRuntime({
            runtimeGeneration: runtimeGenerationRef.current,
          }),
        );
      } else {
        dispatch(
          seedRotationFromTransition({
            yaw3600:
              transition.startAngle ??
              store.getState().rotation.current.yaw3600,
            pitch: 0,
          }),
        );
      }
      dispatch(scenePrefetched(transition.scene));
      dispatch(activateScene(transition.sceneId));
      setPendingTransition(null);
      const presentation = {
        sceneId: transition.sceneId,
        token: transition.token,
        dissolve: transition.dissolve,
        runtimeGeneration: runtimeGenerationRef.current,
        checkpointOnReady: transition.checkpointOnReady,
      };
      presentingTransitionRef.current = presentation;
      setPresentingTransition(presentation);
      reportCurrentScene(transition.sceneId);
    },
    [dispatch, reportCurrentScene, store],
  );

  const handleSceneAssetsReady = useCallback(
    (readySceneId: number) => {
      if (!pendingTransition || pendingTransition.sceneId !== readySceneId) {
        return;
      }
      commitPendingTransition(pendingTransition);
    },
    [commitPendingTransition, pendingTransition],
  );

  const handleScenePresented = useCallback(
    (presentation: ScenePresentationRequest) => {
      if (
        !presentingTransition ||
        presentation.token !== transitionTokenRef.current ||
        presentation.token !== presentingTransition.token ||
        presentation.sceneId !== presentingTransition.sceneId
      ) {
        return;
      }

      // This exact renderer callback already proves the active scene/assets;
      // avoid starting a second resume-style presentation after its cover clears.
      presentationKeyRef.current = presentationKey;
      presentingTransitionRef.current = null;
      setPresentingTransition(null);
      const overlay = dissolveOverlayRef.current;
      const reduceMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      const shouldDissolve = presentingTransition.dissolve && !reduceMotion;
      const releaseTransition = () => {
        if (presentation.token !== transitionTokenRef.current) return;
        if (
          presentingTransition.checkpointOnReady &&
          !queuedTransitionRef.current
        ) {
          void checkpointCoordinator?.requestCheckpoint(
            presentingTransition.runtimeGeneration,
          );
        }
        setVisiblePresentation({
          sceneId: presentation.sceneId,
          token: presentation.token,
          generation: presentingTransition.runtimeGeneration,
          assets: visibleAssets,
        });
        transitionInProgressRef.current = false;
        setTransitionActive(false);
      };

      if (!overlay || overlay.dataset.transitionState !== 'covered') {
        releaseTransition();
        return;
      }

      dissolveFrameRef.current = window.requestAnimationFrame(() => {
        dissolveFrameRef.current = null;
        if (shouldDissolve) {
          overlay.dataset.transitionState = 'fading';
          overlay.style.transition = `opacity ${DISSOLVE_DURATION_MS}ms ease-in-out`;
          overlay.style.opacity = '0';
          dissolveCleanupRef.current = window.setTimeout(() => {
            overlay.dataset.transitionState = 'idle';
            overlay.style.pointerEvents = 'none';
            overlay.style.transition = 'none';
            dissolveCleanupRef.current = null;
            releaseTransition();
          }, DISSOLVE_DURATION_MS);
        } else {
          overlay.dataset.transitionState = 'idle';
          overlay.style.opacity = '0';
          overlay.style.pointerEvents = 'none';
          overlay.style.transition = 'none';
          releaseTransition();
        }
      });
    },
    [
      checkpointCoordinator,
      presentationKey,
      presentingTransition,
      visibleAssets,
    ],
  );

  // Keep the timeout for stalled readiness signals. A known failed asset
  // instead retains the outgoing surface until the player retries.
  useEffect(() => {
    if (!pendingTransition || media.failed) return;

    const timeoutId = setTimeout(() => {
      commitPendingTransition(pendingTransition);
    }, 5000);

    return () => clearTimeout(timeoutId);
  }, [commitPendingTransition, media.failed, pendingTransition]);

  useEffect(() => {
    if (!presentingTransition || media.failed) return;

    const token = presentingTransition.token;
    const timeoutId = window.setTimeout(() => {
      if (presentingTransitionRef.current?.token !== token) {
        return;
      }
      console.error(
        'Timed out waiting for the game to draw scene',
        presentingTransition.sceneId,
      );
      presentingTransitionRef.current = null;
      setPresentingTransition(null);
      const overlay = dissolveOverlayRef.current;
      if (overlay) {
        overlay.dataset.transitionState = 'idle';
        overlay.style.opacity = '0';
        overlay.style.pointerEvents = 'none';
        overlay.style.transition = 'none';
      }
      transitionInProgressRef.current = false;
      setTransitionActive(false);
    }, PRESENTATION_TIMEOUT_MS);

    return () => window.clearTimeout(timeoutId);
  }, [media.failed, presentingTransition]);

  const handleLoadScene = useCallback(
    async (sceneId: number) => {
      // Treat external "load scene" the same as an in-game transition
      await handleSceneTransition({
        sceneId,
        dissolve: false,
        checkpointOnReady: false,
        detachRuntime: true,
      });
    },
    [handleSceneTransition],
  );

  const waitForScene = useCallback((sceneId: number) => {
    if (activeSceneIdRef.current === sceneId) {
      return Promise.resolve(true);
    }

    return new Promise<boolean>((resolve) => {
      const startedAt = Date.now();
      const intervalId = window.setInterval(() => {
        if (activeSceneIdRef.current === sceneId) {
          window.clearInterval(intervalId);
          resolve(true);
          return;
        }
        if (Date.now() - startedAt >= 6500) {
          window.clearInterval(intervalId);
          resolve(false);
        }
      }, 50);
    });
  }, []);

  const handleClickHotspot = useCallback(
    async (request: ClickHotspotRequest): Promise<ClickHotspotResult> => {
      const clickHotspot = harnessClickRef.current;
      const currentSceneId =
        activeSceneIdRef.current ?? activeScene?.sceneId ?? 0;

      if (!clickHotspot || media.failed || transitionInProgressRef.current) {
        return {
          requestId: request.requestId,
          outcome: 'stage_not_ready',
          castId: request.hotspot.castId,
          currentSceneId,
          expectedSourceSceneId: request.expectedSourceSceneId,
          expectedSceneId: request.expectedSceneId,
          message: 'Game stage is not ready for hotspot clicks.',
        };
      }

      if (currentSceneId !== request.expectedSourceSceneId) {
        return {
          requestId: request.requestId,
          outcome: 'source_scene_mismatch',
          castId: request.hotspot.castId,
          currentSceneId,
          expectedSourceSceneId: request.expectedSourceSceneId,
          expectedSceneId: request.expectedSceneId,
          message: `Browser is on scene ${currentSceneId}, but the click request targets scene ${request.expectedSourceSceneId}.`,
        };
      }

      const result = clickHotspot(request.hotspot);

      if (result.outcome !== 'applied') {
        return {
          requestId: request.requestId,
          outcome: result.outcome,
          castId: request.hotspot.castId,
          currentSceneId: activeSceneIdRef.current ?? result.sceneId,
          expectedSourceSceneId: request.expectedSourceSceneId,
          expectedSceneId: request.expectedSceneId,
          matchedHotspot: result.matchedHotspot,
          message: result.message,
        };
      }

      const expectedSceneId =
        request.expectedSceneId ??
        result.actionResult.sceneTransition?.sceneId ??
        result.matchedHotspot.targetSceneId;
      let reachedExpectedScene = true;
      if (typeof expectedSceneId === 'number' && expectedSceneId > 0) {
        reachedExpectedScene = await waitForScene(expectedSceneId);
      }

      const observedSceneId = activeSceneIdRef.current ?? result.sceneId;
      if (!reachedExpectedScene) {
        return {
          requestId: request.requestId,
          outcome: 'expected_state_not_reached',
          castId: request.hotspot.castId,
          currentSceneId: observedSceneId,
          expectedSourceSceneId: request.expectedSourceSceneId,
          expectedSceneId,
          matchedHotspot: result.matchedHotspot,
          gamestateUpdates: result.actionResult.gamestateUpdates,
          sceneTransition: result.actionResult.sceneTransition,
          message: `Browser did not reach expected scene ${expectedSceneId}.`,
        };
      }

      return {
        requestId: request.requestId,
        outcome: 'applied',
        castId: request.hotspot.castId,
        currentSceneId: observedSceneId,
        expectedSourceSceneId: request.expectedSourceSceneId,
        expectedSceneId,
        matchedHotspot: result.matchedHotspot,
        gamestateUpdates: result.actionResult.gamestateUpdates,
        sceneTransition: result.actionResult.sceneTransition,
      };
    },
    [activeScene?.sceneId, media.failed, waitForScene],
  );

  useGameControl({
    sessionName: mcpSessionName,
    callbacks: useMemo(
      () => ({
        onLoadScene: handleLoadScene,
        onRotateTo: handleRotateTo,
        onClickHotspot: handleClickHotspot,
      }),
      [handleClickHotspot, handleLoadScene, handleRotateTo],
    ),
    getState,
  });

  if (
    livingSaves.bootstrapPhase !== 'ready' ||
    !gamestates ||
    stageScenes.length === 0 ||
    !activeScene
  ) {
    return (
      <div
        ref={stageRootRef}
        style={{
          width: sizing === 'container' ? '100%' : '100vw',
          height: sizing === 'container' ? '100%' : '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#000',
          position: 'relative',
        }}
      >
        <LoadingIndicator />
      </div>
    );
  }

  return (
    <div
      ref={stageRootRef}
      data-current-scene={activeScene.sceneId}
      data-touch-controls={touchControls}
      style={{
        width: sizing === 'container' ? '100%' : '100vw',
        height: sizing === 'container' ? '100%' : '100vh',
        backgroundColor: '#000',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <div
        ref={stageCaptureSourceRef}
        style={{ position: 'absolute', inset: 0 }}
      >
        <MediaRetryContext.Provider value={media.register}>
          <InteractiveStage
            touchControls={!!touchControls}
            stageScenes={stageScenes}
            activeScene={activeScene}
            pendingScenes={pendingScenes}
            gamestates={gamestates}
            width={width}
            height={height}
            left={left}
            top={top}
            key={livingSaves.runtimeGeneration}
            volume={volume * soundVolume}
            onGameCommand={handleGameCommand}
            rotation={rotation}
            onTransition={handleSceneTransition}
            onSceneAssetsReady={handleSceneAssetsReady}
            presentation={presentingTransition ?? undefined}
            onScenePresented={handleScenePresented}
            onHarnessClickReady={handleHarnessClickReady}
            inputEnabled={
              livingSaves.bootstrapPhase === 'ready' &&
              livingSaves.operation === null &&
              !transitionActive &&
              !media.failed &&
              !gameMenu.open
            }
            onStableAction={handleStableAction}
            onInputControllerReady={handleInputControllerReady}
            skipSceneEntryGeneration={
              livingSaves.skipSceneEntryActions
                ? livingSaves.runtimeGeneration
                : null
            }
          />
        </MediaRetryContext.Provider>
      </div>
      {!media.failed &&
        (pendingTransition || presentingTransition) &&
        policy.mode !== 'tooling' && <LoadingIndicator />}
      {media.failed && (
        <div className={styles.mediaIssue} role="alert">
          <span>Part of this scene couldn’t load.</span>
          <button type="button" onClick={media.retry}>
            Retry
          </button>
          {onReturnToTitle && (
            <button type="button" onClick={onReturnToTitle}>
              Return to Title
            </button>
          )}
        </div>
      )}
      <canvas
        ref={dissolveOverlayRef}
        data-testid="scene-dissolve-overlay"
        data-transition-state="idle"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 10,
          opacity: 0,
          pointerEvents: 'none',
        }}
      />
      {policy.menus &&
        gameMenu.showDiscoveryDuringPlay &&
        !gameMenu.open &&
        width >= 300 &&
        left >= 120 && <DiscoverySummary overlay sideGutterWidth={left} />}
      {policy.menus && !gameMenu.open && (
        <DiscoverySummary overlay completionOnly />
      )}
      {policy.menus && livingSaveCoordinator !== null && (
        <GameMenu
          saveSlots={
            <LivingSaveSlotManager
              title="Save Slots"
              description="Switch journeys, or return to the title to begin an empty slot."
              onSelect={(slot) => {
                void handleSlotSelection(slot);
              }}
            />
          }
          onBeforeOpen={() => {
            stageInputControllerRef.current?.cancelGesture();
          }}
          onVisit={(sceneId) => {
            dispatch(closeGameMenu());
            void handleSceneTransition({ sceneId, dissolve: true });
          }}
          onReturnToTitle={() => onReturnToTitle?.()}
        />
      )}
    </div>
  );
};
