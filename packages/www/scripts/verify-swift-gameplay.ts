import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempDisposable } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCastActive } from '@soapbubble/morpheus-client';
import { fetch as fetchScene } from '@soapbubble/morpheus-client/service/scene';
import { mediaTransition } from 'morpheus/scene/mediaTransition';
import { listScenes } from '@/lib/sceneCatalog';
import { goBackPosition } from '@/morpheus-app/hotspot/clickTargets';
import { handleHotspotAction } from '@/morpheus-app/hotspot/handleHotspotAction';
import { carriedItem } from '@/morpheus-app/hotspot/handlers';
import {
  getActiveHotspots,
  getHotspotCandidates,
  isHotspotCandidate,
} from '@/morpheus-app/hotspot/hotspotEligibility';
import {
  actionType,
  gesture,
  hotspotRectMatchesPosition,
} from '@/morpheus-app/hotspot/matchers';
import { createScriptState } from '@/morpheus-app/hotspot/scripts';
import { MORPHEUS_INITIAL_SCENE_ID } from '@/morpheus-app/storage/livingSaveIdentity';
import { createGenesisLivingSaveEnvelope } from '@/morpheus-app/store/livingSaveCoordinator';
import gamestateReducer, {
  selectGamestatesAccessor,
} from '@/morpheus-app/store/slices/gamestateSlice';
import { activateScene } from '@/morpheus-app/store/slices/sceneSlice';

async function swiftReference(products: string) {
  await using temp = await mkdtempDisposable(
    join(tmpdir(), 'morpheus-gameplay-'),
  );
  const binary = join(temp.path, 'reference');
  const runtime = new URL(
    '../../../../morpheus/morpheus/MorpheusRuntime/',
    import.meta.url,
  );
  const sources = [
    'Model/MorpheusMap',
    'Model/MorpheusBootstrap',
    'Model/GameStateStore',
    'Metal/PanoramaMath',
    'Metal/HotspotHitTester',
    'Persistence/LivingSave',
    'Player/SceneRuntime',
    'Player/HotspotActionRuntime',
    'Player/HotspotScriptRuntime',
    'Player/SceneTransitionCoordinator',
    'Player/MorpheusCarriedItem',
    'Player/MorpheusCursorAsset',
  ];
  execFileSync(
    'swiftc',
    [
      '-parse-as-library',
      ...sources.map((name) => name + '.swift'),
      fileURLToPath(new URL('GameplayReference.swift', import.meta.url)),
      '-o',
      binary,
    ],
    { cwd: runtime, stdio: 'inherit' },
  );
  return execFileSync(
    binary,
    [resolve(products, 'morpheus.app/Contents/Resources')],
    {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    },
  )
    .trim()
    .split('\n');
}

// Compare each record independently, including currently inactive alternatives.
// Stateful sequences and the platform menu commands have separate tests.
async function checkScene(id: number) {
  const scene = await fetchScene(id);
  assert(scene, 'Scene not found ' + id);
  const gamestate = gamestateReducer(undefined, activateScene(id));
  const gamestates = selectGamestatesAccessor({ gamestate });
  const hotspots = getHotspotCandidates(scene);
  const active = getActiveHotspots(hotspots, gamestates);
  const context = {
    hotspots,
    gamestates,
    isPanoScene: scene.sceneType === 1,
    previousSceneId: MORPHEUS_INITIAL_SCENE_ID,
    helpReturnSceneId: MORPHEUS_INITIAL_SCENE_ID,
  };
  const hits = hotspots.flatMap(
    ({ rectLeft, rectTop, rectRight, rectBottom }) =>
      [
        { left: rectLeft, top: rectTop },
        { left: rectRight, top: rectBottom },
        { left: rectRight + 1, top: rectBottom + 1 },
      ].map((point) =>
        active
          .filter(hotspotRectMatchesPosition(point))
          .map((h) => hotspots.indexOf(h)),
      ),
  );
  const back = goBackPosition(context);
  const actions = [];
  for (const [index, hotspot] of hotspots.entries()) {
    if (gesture.isMouseNone(hotspot) || actionType.isDoGameAction(hotspot))
      continue;
    for (const enabled of actionType.isChangeScene(hotspot)
      ? [true, false]
      : [true]) {
      const result = handleHotspotAction({
        ...context,
        hotspot,
        transitionsEnabled: enabled,
        scripts: { state: createScriptState(), mouseIsDown: true },
        startingPosition: {
          top: Math.trunc((hotspot.rectTop + hotspot.rectBottom) / 2),
          left: Math.trunc((hotspot.rectLeft + hotspot.rectRight) / 2),
        },
        currentPosition: { top: hotspot.rectBottom, left: hotspot.rectRight },
      });
      const changes = new Map(
        result.gamestateUpdates.map((u) => [u.stateId, u.value]),
      );
      const move = result.sceneTransition;
      actions.push({
        index,
        enabled,
        updates: [...changes]
          .filter(([key, value]) => gamestates.byId(key).value !== value)
          .sort(([a], [b]) => a - b),
        transition: move
          ? [move.sceneId, Number(move.dissolve), move.startAngle ?? 123]
          : [],
        sample: result.playFrame
          ? [result.playFrame.castId, result.playFrame.frame]
          : [],
      });
    }
  }
  const casts = scene.casts.filter((c) => !isHotspotCandidate(c));
  const completions = casts.flatMap((cast) => {
    const move = mediaTransition(cast, id);
    return move
      ? [
          [
            cast.castId,
            move.sceneId,
            Number(move.dissolve),
            move.startAngle ?? 123,
          ],
        ]
      : [];
  });
  return {
    id,
    casts: casts
      .filter((cast) => isCastActive({ cast, gamestates }))
      .map((c) => c.castId),
    active: active.map((h) => hotspots.indexOf(h)),
    hits,
    carried: carriedItem(active)?.id ?? 0,
    back: back ? [back.left, back.top] : [],
    actions,
    completions,
  };
}

async function main() {
  const products = process.argv[2];
  if (!products)
    throw new Error(
      'Pass the absolute path to the macOS Build/Products/Debug folder',
    );
  const [startup, ...lines] = await swiftReference(products);
  const save = createGenesisLivingSaveEnvelope();
  const fresh = gamestateReducer(undefined, activateScene(save.activeSceneId));
  const states = Object.values(fresh.byId).map((state) => [
    state.stateId,
    state.initialValue,
    state.minValue,
    state.maxValue,
    Number(state.stateWraps),
    state.value,
  ]);
  assert.deepEqual(
    {
      save: { ...save, resumePointId: 'parity', savedAt: 0 },
      states,
    },
    JSON.parse(startup),
  );
  const ids = listScenes()
    .map((scene) => scene.sceneId)
    .sort((a, b) => a - b);
  assert.equal(lines.length, ids.length, 'Apple and web scene counts differ');
  let hitTests = 0,
    actions = 0,
    completions = 0;
  for (const [index, id] of ids.entries()) {
    const result = await checkScene(id);
    const expected: unknown = JSON.parse(lines[index]);
    assert.deepEqual(result, expected);
    hitTests += result.hits.length;
    actions += result.actions.length;
    completions += result.completions.length;
  }
  console.log(
    'Matched Swift in',
    states.length,
    'state definitions,',
    hitTests,
    'hit tests,',
    ids.length,
    'scenes,',
    actions,
    'hotspot cases and',
    completions,
    'media transitions.',
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
