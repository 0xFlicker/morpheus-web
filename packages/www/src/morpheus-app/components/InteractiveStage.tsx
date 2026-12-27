'use client';

import {
  FC,
  useMemo,
  useEffect,
  useCallback,
  useRef,
  useLayoutEffect,
} from 'react';
import { authoredPanoramaAngleToRendererYaw } from 'morpheus/scene/panoramaCoordinates';
import { mediaTransition } from 'morpheus/scene/mediaTransition';
import { TouchControls } from './TouchControls';
import type { GameCommand } from '../hotspot/handleHotspotAction';
import type { SceneTransitionRequest } from 'morpheus/scene/types';

import WebGl from 'morpheus/casts/components/WebGl';
import Special from 'morpheus/casts/components/Special';
import Sounds, { type PlayFrame } from 'morpheus/casts/components/Sounds';
import { getStageSoundCasts } from 'morpheus/casts/soundPolicy';
import {
  coversAuthoredStage,
  isFlatVisual,
  areRequiredRenderersReady,
  getScenePresentationRenderers,
  type ScenePresentationRequest,
  type SceneRenderer,
} from 'morpheus/casts/presentation';
import { isCastActive, Gamestates } from '@soapbubble/morpheus-client';
import type { Scene, SupportedSoundCasts } from 'morpheus/casts/types';
import {
  useInputHandler,
  type HarnessClickHandler,
} from '../hooks/useInputHandler';

export interface RotationState {
  x: number;
  y: number;
  offsetX: number;
}

export type ExternalRotation = {
  yaw3600: number;
  pitch: number;
};

export type StageInputController = {
  cancelGesture: () => boolean;
};

interface InteractiveStageProps {
  stageScenes: Scene[];
  activeScene: Scene;
  pendingScenes?: Scene[];
  gamestates: Gamestates;
  width?: number;
  height?: number;
  top?: number;
  left?: number;
  volume?: number;
  onGameCommand?: (command: GameCommand) => void;
  rotation: ExternalRotation;
  onTransition?: (transition: SceneTransitionRequest) => Promise<boolean>;
  onSceneAssetsReady?: (sceneId: number) => void;
  presentation?: ScenePresentationRequest;
  onScenePresented?: (presentation: ScenePresentationRequest) => void;
  onHarnessClickReady?: (handler: HarnessClickHandler | null) => void;
  inputEnabled?: boolean;
  /** When true, do not draw the game cursor (capture / OG stills). */
  hideCursor?: boolean;
  touchControls?: boolean;
  onStableAction?: () => void;
  onInputControllerReady?: (controller: StageInputController | null) => void;
  skipSceneEntryGeneration?: number | null;
}

function ignoreRendererRef() {}

function textureRotation({ yaw3600, pitch }: ExternalRotation): RotationState {
  const x = (authoredPanoramaAngleToRendererYaw(yaw3600) * 3072) / 3600;
  return { x, y: pitch, offsetX: Math.floor(x / 24) * 24 };
}

const InteractiveStage: FC<InteractiveStageProps> = ({
  stageScenes,
  activeScene,
  pendingScenes = [],
  gamestates,
  width = 800,
  height = 600,
  top = 0,
  left = 0,
  volume = 0.5,
  onGameCommand,
  rotation,
  onTransition,
  onSceneAssetsReady,
  presentation,
  onScenePresented,
  onHarnessClickReady,
  inputEnabled = true,
  hideCursor = false,
  touchControls = false,
  onStableAction,
  onInputControllerReady,
  skipSceneEntryGeneration = null,
}) => {
  const isPanoScene = activeScene.sceneType === 1;
  // Keep a partial overlay's background at the view where the player left it.
  const panoRotation = useRef(rotation);
  useLayoutEffect(() => {
    if (isPanoScene) panoRotation.current = rotation;
  }, [isPanoScene, rotation]);
  const internalRotation = textureRotation(
    isPanoScene ? rotation : panoRotation.current,
  );
  const { webGlScenes, specialScenes } = useMemo(() => {
    const webGlScenes: Scene[] = [];
    const specialScenes: Scene[] = [];
    for (const scene of stageScenes) {
      const visible = scene.casts.filter((cast) =>
        isCastActive({ cast, gamestates }),
      );
      const flat = visible.filter((cast) => isFlatVisual(cast, scene));
      if (scene.sceneId === activeScene.sceneId || flat.length)
        specialScenes.push(scene);
      if (flat.some(coversAuthoredStage)) break;
      if (visible.some((cast) => cast.__t === 'PanoCast')) {
        webGlScenes.push(scene);
        break;
      }
    }
    return { webGlScenes, specialScenes };
  }, [activeScene.sceneId, gamestates, stageScenes]);

  const samples = useRef(new Map<number, PlayFrame>());
  const onAudioCastRef = useCallback((id: number, play: PlayFrame | null) => {
    if (play) samples.current.set(id, play);
    else samples.current.delete(id);
  }, []);
  const onPlayFrame = useCallback((id: number, frame: number) => {
    samples.current.get(id)?.(frame);
  }, []);
  const [cursor, pointerHandler, clickHotspot, inputController, touch] =
    useInputHandler({
      scene: activeScene,
      gamestates,
      isPanoScene,
      screenWidth: width,
      screenHeight: height,
      inputEnabled,
      touchControls,
      onTransition,
      onGameCommand,
      onPlayFrame,
      onActionSettled: onStableAction,
      skipSceneEntryGeneration,
    });

  const specialCursor = useMemo(
    () => (hideCursor ? { top: 0, left: 0, image: undefined } : cursor),
    [cursor, hideCursor],
  );

  useEffect(() => {
    onHarnessClickReady?.(inputEnabled ? clickHotspot : null);
    return () => onHarnessClickReady?.(null);
  }, [clickHotspot, inputEnabled, onHarnessClickReady]);

  useEffect(() => {
    onInputControllerReady?.(inputController);
    return () => onInputControllerReady?.(null);
  }, [inputController, onInputControllerReady]);

  const aggregatedSoundCasts = useMemo(
    () => getStageSoundCasts({ activeScene, gamestates }),
    [activeScene, gamestates],
  );

  const handleAudioCastEnded = useCallback(
    (cast: SupportedSoundCasts) => {
      const transition = mediaTransition(cast, activeScene.sceneId);
      if (transition) void onTransition?.(transition);
    },
    [activeScene.sceneId, onTransition],
  );

  const {
    requirements: pendingRendererRequirements,
    panoScenes: pendingPanoScenes,
    specialScenes: pendingSpecialScenes,
  } = useMemo(() => {
    const requirements = new Map<number, ReadonlySet<SceneRenderer>>();
    const panoScenes: Scene[] = [];
    const specialScenes: Scene[] = [];
    for (const scene of pendingScenes) {
      const required = getScenePresentationRenderers(scene, gamestates);
      requirements.set(scene.sceneId, required);
      if (required.has('webgl')) panoScenes.push(scene);
      if (required.has('special')) specialScenes.push(scene);
    }
    return { requirements, panoScenes, specialScenes };
  }, [gamestates, pendingScenes]);
  const readyRenderersBySceneRef = useRef(
    new Map<number, Set<SceneRenderer>>(),
  );
  const assetsReadyNotifiedRef = useRef(new Set<number>());

  const handleRendererAssetsReady = useCallback(
    (renderer: SceneRenderer, sceneId: number) => {
      const required = pendingRendererRequirements.get(sceneId);
      if (!required?.has(renderer)) {
        return;
      }
      const ready = readyRenderersBySceneRef.current.get(sceneId) ?? new Set();
      ready.add(renderer);
      readyRenderersBySceneRef.current.set(sceneId, ready);
      if (
        !assetsReadyNotifiedRef.current.has(sceneId) &&
        areRequiredRenderersReady(required, ready)
      ) {
        assetsReadyNotifiedRef.current.add(sceneId);
        onSceneAssetsReady?.(sceneId);
      }
    },
    [onSceneAssetsReady, pendingRendererRequirements],
  );

  useEffect(() => {
    const pendingIds = new Set(pendingScenes.map((scene) => scene.sceneId));
    for (const sceneId of readyRenderersBySceneRef.current.keys()) {
      if (!pendingIds.has(sceneId)) {
        readyRenderersBySceneRef.current.delete(sceneId);
      }
    }
    for (const sceneId of assetsReadyNotifiedRef.current) {
      if (!pendingIds.has(sceneId)) {
        assetsReadyNotifiedRef.current.delete(sceneId);
      }
    }
    for (const scene of pendingScenes) {
      const required = pendingRendererRequirements.get(scene.sceneId);
      const ready =
        readyRenderersBySceneRef.current.get(scene.sceneId) ?? new Set();
      if (
        required &&
        areRequiredRenderersReady(required, ready) &&
        !assetsReadyNotifiedRef.current.has(scene.sceneId)
      ) {
        assetsReadyNotifiedRef.current.add(scene.sceneId);
        onSceneAssetsReady?.(scene.sceneId);
      }
    }
  }, [onSceneAssetsReady, pendingRendererRequirements, pendingScenes]);

  const presentationRequirements = useMemo(() => {
    if (!presentation || presentation.sceneId !== activeScene.sceneId) {
      return new Set<SceneRenderer>();
    }
    return getScenePresentationRenderers(activeScene, gamestates);
  }, [activeScene, gamestates, presentation]);
  const presentedRenderersRef = useRef(new Map<number, Set<SceneRenderer>>());
  const presentationNotifiedRef = useRef(new Set<number>());
  const handleRendererPresented = useCallback(
    (renderer: SceneRenderer, request: ScenePresentationRequest) => {
      if (
        !presentation ||
        request.token !== presentation.token ||
        request.sceneId !== presentation.sceneId ||
        !presentationRequirements.has(renderer)
      ) {
        return;
      }
      const presented =
        presentedRenderersRef.current.get(request.token) ?? new Set();
      presented.add(renderer);
      presentedRenderersRef.current.set(request.token, presented);
      if (
        !presentationNotifiedRef.current.has(request.token) &&
        areRequiredRenderersReady(presentationRequirements, presented)
      ) {
        presentationNotifiedRef.current.add(request.token);
        onScenePresented?.(request);
      }
    },
    [onScenePresented, presentation, presentationRequirements],
  );

  useEffect(() => {
    if (!presentation) {
      presentedRenderersRef.current.clear();
      presentationNotifiedRef.current.clear();
      return;
    }
    for (const token of presentedRenderersRef.current.keys()) {
      if (token !== presentation.token) {
        presentedRenderersRef.current.delete(token);
        presentationNotifiedRef.current.delete(token);
      }
    }
    const presented =
      presentedRenderersRef.current.get(presentation.token) ?? new Set();
    if (
      !presentationNotifiedRef.current.has(presentation.token) &&
      areRequiredRenderersReady(presentationRequirements, presented)
    ) {
      presentationNotifiedRef.current.add(presentation.token);
      onScenePresented?.(presentation);
    }
  }, [onScenePresented, presentation, presentationRequirements]);

  const handleWebGlAssetsReady = useCallback(
    (sceneId: number) => handleRendererAssetsReady('webgl', sceneId),
    [handleRendererAssetsReady],
  );
  const handleSpecialAssetsReady = useCallback(
    (sceneId: number) => handleRendererAssetsReady('special', sceneId),
    [handleRendererAssetsReady],
  );
  const handleWebGlPresented = useCallback(
    (request: ScenePresentationRequest) =>
      handleRendererPresented('webgl', request),
    [handleRendererPresented],
  );
  const handleSpecialPresented = useCallback(
    (request: ScenePresentationRequest) =>
      handleRendererPresented('special', request),
    [handleRendererPresented],
  );

  return (
    <>
      <div
        style={{
          position: 'absolute',
          width: `${width}px`,
          height: `${height}px`,
          overflow: 'hidden',
          pointerEvents: 'auto',
          cursor: 'none',
          left: `${left}px`,
          top: `${top}px`,
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          WebkitTapHighlightColor: 'transparent',
        }}
      >
        <WebGl
          stageScenes={webGlScenes}
          pendingScenes={pendingPanoScenes}
          gamestates={gamestates}
          setCamera={ignoreRendererRef}
          setPanoObject={ignoreRendererRef}
          rotation={internalRotation}
          volume={volume}
          top={0}
          left={0}
          width={width}
          height={height}
          onSceneAssetsReady={handleWebGlAssetsReady}
          presentation={
            presentationRequirements.has('webgl') ? presentation : undefined
          }
          onScenePresented={handleWebGlPresented}
          onTransition={onTransition}
        />
        <Special
          cursor={specialCursor}
          setDoneObserver={ignoreRendererRef}
          stageScenes={specialScenes}
          pendingScenes={pendingSpecialScenes}
          gamestates={gamestates}
          volume={volume}
          top={0}
          left={0}
          width={width}
          height={height}
          {...pointerHandler}
          onTransition={onTransition}
          onSceneAssetsReady={handleSpecialAssetsReady}
          presentation={
            presentationRequirements.has('special') ? presentation : undefined
          }
          onScenePresented={handleSpecialPresented}
        />
        {aggregatedSoundCasts.length > 0 && (
          <Sounds
            soundCasts={aggregatedSoundCasts}
            volume={volume}
            onAudioCastEnded={handleAudioCastEnded}
            onAudioCastRef={onAudioCastRef}
          />
        )}
      </div>
      {touchControls && <TouchControls {...touch} />}
    </>
  );
};

export default InteractiveStage;
