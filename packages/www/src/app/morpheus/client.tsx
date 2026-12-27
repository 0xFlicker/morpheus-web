'use client';

import type { CSSProperties } from 'react';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { PanoCast } from 'morpheus/casts/types';
import { mediaSourceFailed } from 'morpheus/casts/components/mediaPlayback';
import { isCastActive } from 'morpheus/gamestate/isActive';
import { useHDAssetsEnabled } from 'service/useHDAssetsEnabled';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';

import { useMorpheusCloud } from '@/morpheus-app/cloud/CloudProvider';
import { CloudPlayerDetails } from '@/morpheus-app/cloud/CloudPlayerDetails';
import { LoadingIndicator } from '@/morpheus-app/components/LoadingIndicator';
import { GameStageShell } from '@/morpheus-app/components/GameStageShell';
import { LivingSaveSlotManager } from '@/morpheus-app/components/save-slots/LivingSaveSlotManager';
import { RuntimeProvider } from '@/morpheus-app/runtime/RuntimeProvider';
import { gamePhaseReducer } from '@/morpheus-app/runtime/gamePhase';
import { fullGameRuntimePolicy } from '@/morpheus-app/runtime/runtimePolicy';
import { useLivingSaveCoordinator } from '@/morpheus-app/store/LivingSaveCoordinatorContext';
import { MORPHEUS_INITIAL_SCENE_ID } from '@/morpheus-app/storage/livingSaveIdentity';
import { selectGamestatesAccessor } from '@/morpheus-app/store/slices/gamestateSlice';
import { useAppSelector } from '@/morpheus-app/store/hooks';
import { createBrowserLivingSaveCoordinator } from '@/morpheus-app/store/livingSaveCoordinator';
import { selectLivingSaves } from '@/morpheus-app/store/slices/livingSavesSlice';
import type { LivingSaveSlotSummary } from '@/morpheus-app/store/slices/livingSavesSlice';
import { selectSoundVolume } from '@/morpheus-app/runtime/playerPreferences';
import type { AppStore } from '@/morpheus-app/store/store';
import { getAssetUrl } from '@/service/gamedb';
import { createIntroCompletionGate } from '../introCompletionGate';
import styles from './title-screen.module.css';

const assetBase =
  process.env.NEXT_PUBLIC_MORPHEUS_ASSET_BASE?.replace(/\/+$/, '') ||
  '/morpheus-assets';
const introMovie = 'GameDB/Deck1/introMOV';
const TITLE_ART_STYLE: CSSProperties & { '--title-image': string } = {
  '--title-image': `url("${assetBase}/texture/title.png")`,
};

// Share the opening panorama request with the renderer without starting a
// second stage, playing its audio or marking it discovered during the intro.
function OpeningPanorama() {
  const scene = useAppSelector(
    (state) => state.scene.byId[MORPHEUS_INITIAL_SCENE_ID],
  );
  const gamestates = useAppSelector(selectGamestatesAccessor);
  const pano = scene?.casts.find(
    (cast): cast is PanoCast =>
      cast.__t === 'PanoCast' && isCastActive({ cast, gamestates }),
  );
  return pano ? (
    <link
      rel="preload"
      as="image"
      crossOrigin="anonymous"
      href={getAssetUrl(pano.fileName, 'png')}
    />
  ) : null;
}

const FullGame = ({ mcpSessionName }: { mcpSessionName: string | null }) => {
  const cloud = useMorpheusCloud();
  const coordinator = useLivingSaveCoordinator();
  const livingSaves = useAppSelector(selectLivingSaves);
  const hdEnabled = useHDAssetsEnabled();
  const soundVolume = useAppSelector(selectSoundVolume);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [introWaiting, setIntroWaiting] = useState(false);
  const mountedRef = useRef(true);
  const selectingSlotRef = useRef(false);
  const introCompletionGateRef = useRef(createIntroCompletionGate());
  const introPlaybackGenerationRef = useRef(0);
  const introPlaybackActiveRef = useRef(false);
  const cancelIntroErrorListenerRef = useRef<(() => void) | undefined>(
    undefined,
  );
  const [phase, sendPhase] = useReducer(gamePhaseReducer, 'title');
  const setPlayingRef = useRef(cloud?.setPlaying);
  setPlayingRef.current = cloud?.setPlaying;
  useEffect(() => {
    setPlayingRef.current?.(phase === 'stage');
  }, [phase]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelIntroErrorListenerRef.current?.();
      cancelIntroErrorListenerRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    if (livingSaves.bootstrapPhase !== 'idle') {
      return;
    }
    void coordinator.bootstrap();
  }, [coordinator, livingSaves.bootstrapPhase]);

  const clearIntroErrorListener = useCallback(() => {
    cancelIntroErrorListenerRef.current?.();
    cancelIntroErrorListenerRef.current = undefined;
  }, []);

  const stopIntroPlayback = useCallback(() => {
    const video = videoRef.current;
    introPlaybackActiveRef.current = false;
    introPlaybackGenerationRef.current += 1;
    clearIntroErrorListener();
    video?.pause();
    if (video) {
      video.currentTime = 0;
    }
  }, [clearIntroErrorListener]);

  const startGame = useCallback(() => {
    selectingSlotRef.current = false;
    stopIntroPlayback();
    sendPhase({ type: 'game-ready' });
  }, [stopIntroPlayback]);

  const finishIntro = useCallback(() => {
    if (introCompletionGateRef.current.markIntroFinished()) {
      startGame();
    }
  }, [startGame]);

  const returnToTitle = useCallback(() => {
    selectingSlotRef.current = false;
    introCompletionGateRef.current.reset();
    stopIntroPlayback();
    sendPhase({ type: 'return-to-title' });
  }, [stopIntroPlayback]);

  const playIntro = useCallback(
    (retry = false) => {
      const video = videoRef.current;
      if (!video) {
        sendPhase({ type: 'start-failed' });
        return;
      }

      const playbackGeneration = ++introPlaybackGenerationRef.current;
      introPlaybackActiveRef.current = true;
      setIntroWaiting(true);
      clearIntroErrorListener();
      const handleError = () => {
        if (
          mountedRef.current &&
          introPlaybackActiveRef.current &&
          playbackGeneration === introPlaybackGenerationRef.current
        ) {
          sendPhase({ type: 'start-failed' });
        }
      };
      const lastSource = video.querySelector('source:last-of-type');
      video.addEventListener('error', handleError, { once: true });
      lastSource?.addEventListener('error', handleError, { once: true });
      cancelIntroErrorListenerRef.current = () => {
        video.removeEventListener('error', handleError);
        lastSource?.removeEventListener('error', handleError);
      };
      if (retry || mediaSourceFailed(video)) video.load();
      video.currentTime = 0;
      video.volume = soundVolume;
      void video.play().catch(handleError);
    },
    [clearIntroErrorListener, soundVolume],
  );

  const selectSlot = useCallback(
    async (slot: LivingSaveSlotSummary) => {
      if (selectingSlotRef.current || phase !== 'title') {
        return;
      }
      if (slot.state === 'unloadable') {
        return;
      }

      cloud?.acknowledgeNotice();
      selectingSlotRef.current = true;
      const isNewSlot = slot.state === 'empty';
      if (isNewSlot) {
        // iOS only permits audible media to start directly from the tap that
        // requested it. Creating the slot first crosses an async boundary and
        // turns this into a policy-blocked autoplay attempt.
        introCompletionGateRef.current.reset();
        sendPhase({ type: 'new-game-selected' });
        playIntro();
      }
      const outcome = isNewSlot
        ? await coordinator.createNewSlot(slot.slotId)
        : await coordinator.restoreSlot(slot.slotId);

      if (!mountedRef.current) {
        return;
      }
      if (!outcome.ok) {
        if (isNewSlot) {
          returnToTitle();
        }
        selectingSlotRef.current = false;
        return;
      }
      if (isNewSlot && introCompletionGateRef.current.markSaveReady()) {
        startGame();
      }
      if (!isNewSlot) {
        startGame();
      }
    },
    [cloud, coordinator, phase, playIntro, returnToTitle, startGame],
  );

  if (phase === 'stage') {
    return (
      <GameStageShell
        mcpSessionName={mcpSessionName}
        onReturnToTitle={returnToTitle}
      />
    );
  }

  return (
    <main className={styles.screen} data-title-phase={phase}>
      <section
        className={`${styles.title} ${phase === 'title' ? styles.visible : ''}`}
        aria-hidden={phase !== 'title'}
      >
        <div className={styles.titleArt} style={TITLE_ART_STYLE}>
          <div className={styles.slotHub}>
            <CloudPlayerDetails showNotice />
            <LivingSaveSlotManager
              title="Choose your journey"
              onSelect={(slot) => {
                void selectSlot(slot);
              }}
            />
          </div>
        </div>
      </section>

      {phase === 'intro' && <OpeningPanorama />}
      <section
        className={`${styles.intro} ${phase === 'intro' ? styles.visible : ''}`}
        aria-hidden={phase !== 'intro'}
      >
        <video
          key={hdEnabled ? 'hd' : 'sd'}
          ref={videoRef}
          className={styles.introMovie}
          preload="metadata"
          playsInline
          onWaiting={() => setIntroWaiting(true)}
          onPlaying={() => setIntroWaiting(false)}
          onEnded={finishIntro}
        >
          <source
            src={getAssetUrl(introMovie, 'mp4', hdEnabled)}
            type="video/mp4"
          />
          <source
            src={getAssetUrl(introMovie, 'webm', hdEnabled)}
            type="video/webm"
          />
        </video>
        {phase === 'intro' && introWaiting && <LoadingIndicator />}
        <button
          type="button"
          className={styles.skipButton}
          onClick={finishIntro}
          tabIndex={phase === 'intro' ? 0 : -1}
        >
          Skip intro
        </button>
      </section>

      {phase === 'error' && (
        <section className={styles.error} role="alert">
          <p>The intro couldn’t play.</p>
          <button
            type="button"
            onClick={() => {
              sendPhase({ type: 'retry-intro' });
              playIntro(true);
            }}
          >
            Retry intro
          </button>
          <button type="button" onClick={finishIntro}>
            Start game
          </button>
          <button type="button" onClick={returnToTitle}>
            Return to Title
          </button>
        </section>
      )}
    </main>
  );
};

export const Client = ({
  mcpSessionName = null,
}: {
  mcpSessionName?: string | null;
}) => {
  const createCoordinator = useCallback(
    (store: AppStore) =>
      createBrowserLivingSaveCoordinator({
        dispatch: store.dispatch,
        getState: store.getState,
        fetchScene: async (sceneId) => {
          try {
            return (await fetchScene(sceneId)) ?? null;
          } catch {
            return null;
          }
        },
      }),
    [],
  );

  return (
    <RuntimeProvider
      policy={fullGameRuntimePolicy}
      cloudEnabled
      createLivingSaveCoordinator={createCoordinator}
    >
      <FullGame mcpSessionName={mcpSessionName} />
    </RuntimeProvider>
  );
};
