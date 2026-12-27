import type { Hotspot } from 'morpheus/casts/types';
import { CURSOR_FILES, CURSOR_IDS } from 'morpheus/game/cursors';
import {
  goBackPosition,
  isDiscreteClick,
  type ClickContext,
} from './clickTargets';
import { isContinuousControl } from './continuousControls';
import type { Position } from './handleHotspotAction';
import { getActiveHotspots } from './hotspotEligibility';
import {
  actionType,
  coversStage,
  gesture,
  hotspotRectMatchesPosition,
} from './matchers';

const carriedItems = new Map([
  [CURSOR_IDS.CARD, 'Queen card'],
  [CURSOR_IDS.RED_POTION, 'Serum'],
  [CURSOR_IDS.MAGNIFYING_GLASS, 'Magnifying glass'],
  [CURSOR_IDS.RED_PIN, 'Red map pin'],
  [CURSOR_IDS.PURPLE_PIN, 'Purple map pin'],
  [CURSOR_IDS.YELLOW_PIN, 'Yellow map pin'],
  [CURSOR_IDS.BLUE_PIN, 'Blue map pin'],
  [CURSOR_IDS.GREEN_PIN, 'Green map pin'],
  [CURSOR_IDS.PICKAXE, 'Pickaxe'],
]);

export function cursorPath(id: number) {
  return '/image/cursors/' + CURSOR_FILES[id];
}

export function carriedItem(active: Hotspot[]) {
  const global = active.find(
    (h) =>
      gesture.isMouseNone(h) &&
      coversStage(h) &&
      h.cursorShapeWhenActive !== 0 &&
      h.param1 === 0 &&
      h.param2 === 0 &&
      h.param3 === -1,
  );
  const id = (
    global ?? active.find((h) => carriedItems.has(h.cursorShapeWhenActive))
  )?.cursorShapeWhenActive;
  if (id && CURSOR_FILES[id])
    return { id, label: carriedItems.get(id) ?? 'Carried item' };
}

export function resolveCursor(
  context: ClickContext,
  position: Position,
  captured: Hotspot[] = [],
) {
  const active = getActiveHotspots(context.hotspots, context.gamestates);
  const hits = active.filter(hotspotRectMatchesPosition(position));
  const clickable = hits.some(isDiscreteClick);
  for (const hotspot of active) {
    const hit = hits.includes(hotspot);
    const dragging = captured.includes(hotspot);
    if (!hit && !dragging) continue;
    if (actionType.isChangeCursor(hotspot)) {
      if (!hit || !hotspot.param1) continue;
      const id = context.gamestates.byId(hotspot.param1).value + hotspot.param2;
      if (CURSOR_FILES[id]) return { id, clickable };
      continue;
    }
    const id = hotspot.cursorShapeWhenActive;
    if (id === CURSOR_IDS.HAND && isContinuousControl(hotspot)) {
      return {
        id: dragging ? CURSOR_IDS.CLOSED : CURSOR_IDS.OPEN,
        clickable: false,
      };
    }
    if (hit && CURSOR_FILES[id]) return { id, clickable };
  }
  return { id: CURSOR_IDS.WHEEL, clickable: false };
}

export function resolveTouchCursor(
  context: ClickContext,
  position: Position | null,
  captured?: Hotspot[],
) {
  const cursor = position && resolveCursor(context, position, captured);
  if (
    position &&
    cursor &&
    cursor.id !== CURSOR_IDS.WHEEL &&
    cursor.id !== CURSOR_IDS.GO_BACK
  ) {
    return { id: cursor.id, action: cursor.clickable ? position : undefined };
  }
  const action = goBackPosition(
    context,
    cursor?.id === CURSOR_IDS.GO_BACK ? (position ?? undefined) : undefined,
  );
  if (action) return { id: CURSOR_IDS.GO_BACK, action };
}
