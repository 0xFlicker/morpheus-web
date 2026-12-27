import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit, type Page } from 'playwright';
import {
  route,
  swiftChanges,
} from '../src/morpheus-app/hotspot/playthrough.route';
import { createAppStore } from '../src/morpheus-app/store/store';
import { parseLivingSaveSessionEnvelope } from '../src/morpheus-app/storage/livingSaveSchema';

async function verifySave(page: Page) {
  // Wait for the checkpoint to finish in IndexedDB before refreshing.
  await page.getByRole('button', { name: 'Open game menu' }).click();
  await page.getByRole('button', { name: 'Save Slots' }).click();
  const slot = page.getByRole('button', {
    name: 'Slot 1 Active save Scene 224050',
  });
  await slot.waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await slot.waitFor();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await pending;
  const saved = parseLivingSaveSessionEnvelope(
    JSON.parse(await readFile(await download.path(), 'utf8')),
  );
  if (!saved.success) throw new Error(saved.issues.join('\n'));
  const expected = Object.fromEntries(
    Object.values(createAppStore().getState().gamestate.byId).map((state) => [
      state.stateId,
      state.value,
    ]),
  );
  for (const changes of Object.values(swiftChanges))
    Object.assign(expected, changes);
  assert.deepEqual(saved.data.gamestateValues, expected);
  assert.equal(saved.data.activeSceneId, 224050);
  assert.equal(saved.data.returnSceneId, 2240);
  assert.deepEqual(saved.data.rotation, { yaw3600: 621, pitch: 0 });
  await slot.click();
}

async function verify(page: Page, origin: string, explorer: boolean) {
  await page.goto(origin + (explorer ? '/scene/2000' : '/morpheus'), {
    waitUntil: 'domcontentloaded',
  });
  if (!explorer) {
    await page.getByRole('button', { name: 'Slot 1 Empty slot' }).click();
    await page.getByRole('button', { name: 'Skip intro' }).click();
  }
  const stage = page.locator('[data-current-scene]');
  const canvas = page.getByTestId('game-input');
  await canvas.waitFor();
  // Recreating this context on every return from a travel movie exhausts
  // WebKit's context limit partway through the route.
  const panorama = await stage
    .getByTestId('panorama-renderer')
    .locator('canvas')
    .elementHandle();
  if (!panorama) throw new Error('Opening panorama canvas missing');
  await stage.evaluate((el) =>
    el.scrollIntoView({ block: 'center', behavior: 'instant' }),
  );
  // Immediate stills may advance before the next Playwright command arrives.
  const visits = await stage.evaluateHandle((el) => {
    const ids: number[] = [];
    new MutationObserver(() =>
      ids.push(Number(el.getAttribute('data-current-scene'))),
    ).observe(el, { attributeFilter: ['data-current-scene'] });
    return ids;
  });
  const ready = async (id: number) => {
    await page.waitForFunction(
      (id) =>
        document
          .querySelector('[data-current-scene]')
          ?.getAttribute('data-current-scene') === String(id) &&
        document
          .querySelector('[data-testid="scene-dissolve-overlay"]')
          ?.getAttribute('data-transition-state') === 'idle',
      id,
    );
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };

  for (const [index, step] of route.entries()) {
    const [action, sceneId] = step;
    console.log('Step', index + 1, ...step);
    if (action === 'wait') {
      await page.waitForFunction(
        ({ visits, sceneId }) => visits.includes(sceneId),
        { visits, sceneId },
      );
      continue;
    }
    await ready(sceneId);
    await visits.evaluate((ids) => {
      ids.length = 0;
    });
    const box = await canvas.boundingBox();
    if (!box) throw new Error('Canvas missing from ' + sceneId);
    const at = (x: number, y: number): [number, number] => [
      box.x + (x * box.width) / 640,
      box.y + (y * box.height) / 400,
    ];
    const drag = async (
      x: number,
      y: number,
      endX: number,
      endY: number,
      steps: number,
    ) => {
      await page.mouse.move(...at(x, y));
      await page.mouse.down();
      await page.mouse.move(...at(endX, endY), { steps });
      await page.mouse.up();
      await page.evaluate(() => new Promise(requestAnimationFrame));
    };
    if (step[0] === 'slide') {
      const [, , , , x, y, endX, endY] = step;
      // Swift sends one update at the endpoint. A slow drag can correctly
      // trigger an Always action one increment earlier.
      await drag(x, y, endX, endY, 1);
      continue;
    }
    const [, , target, left, top] = step;
    let point = at(left, top);
    if (step[0] !== 'flat') {
      // A symmetric drag from x=497 to x=143 at the horizon turns the
      // original 486-pixel focal length camera 400 tenths of a degree.
      // Stay clear of edge scrolling, then click at the remaining offset.
      let offset = ((left - step[5] + 5400) % 3600) - 1800;
      while (Math.abs(offset) > 225) {
        const direction = Math.sign(offset);
        await drag(320 + 177 * direction, 200, 320 - 177 * direction, 200, 8);
        offset -= 400 * direction;
      }
      point = at(320 + offset, 200 + Math.max(-175, Math.min(175, top)));
    }
    if (action === 'hover') await page.mouse.move(...point);
    else await page.mouse.click(...point);
    await page.waitForFunction(
      ({ visits, target }) => visits.includes(target),
      { visits, target },
    );
  }
  await ready(224050);
  if (
    !(await panorama.evaluate(
      (canvas) =>
        canvas.isConnected &&
        canvas instanceof HTMLCanvasElement &&
        canvas.getContext('webgl2')?.isContextLost() === false,
    ))
  )
    throw new Error('The stage lost or replaced its panorama context');
  assert.equal(
    new URL(page.url()).pathname,
    explorer ? '/scene/224050' : '/morpheus',
  );
  if (!explorer) {
    await verifySave(page);
    await ready(224050);
  }
}

async function main() {
  const { origin, protocol, hostname } = new URL(
    process.argv[2] ?? 'http://localhost:3000',
  );
  if (protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(hostname)) {
    throw new Error('Pass the local HTTP server URL');
  }
  const engine = process.argv[3] ?? 'chromium';
  if (engine !== 'chromium' && engine !== 'webkit')
    throw new Error('Select chromium or webkit');
  const mode = process.argv[4] ?? 'game';
  if (mode !== 'explorer' && mode !== 'game')
    throw new Error('Select game or explorer');
  const browser =
    engine === 'webkit'
      ? await webkit.launch()
      : await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
    });
    // Keep the playthrough in this fresh browser's local save slots. Let
    // account loading finish normally, but don't register or sync a player.
    const cloud = origin + '/api/cloud/';
    await page.route(cloud + '**', (route) =>
      route.abort('internetdisconnected'),
    );
    // The long engine cutscene alone lasts 55 seconds at normal speed.
    page.setDefaultTimeout(120000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const { url } = message.location();
      if (url.startsWith(cloud)) return;
      // Next prefetches posters for the scene index even when a local
      // installation has only GameDB. Report those separately from play.
      if (mode === 'explorer' && url.startsWith(origin + '/previews/scenes/')) {
        console.warn(url, message.text());
        return;
      }
      errors.push(message.text());
    });
    try {
      await verify(page, origin, mode === 'explorer');
      if (errors.length) throw new Error(errors.join('\n'));
    } catch (error) {
      const scene = await page.evaluate(() =>
        document
          .querySelector('[data-current-scene]')
          ?.getAttribute('data-current-scene'),
      );
      console.error('Last scene', scene, 'at', page.url());
      throw error;
    }
    console.log(engine, mode, 'passed', route.length, 'steps at scene 224050.');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
