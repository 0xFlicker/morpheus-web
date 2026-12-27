import { ACTION_TYPES, GESTURES } from 'morpheus/constants';
import type { Hotspot } from 'morpheus/casts/types';
import type { Matcher } from '@/utils/matchers';

export const gesture = GESTURES.reduce<Record<string, Matcher<Hotspot>>>(
  (memo, curr, index) => {
    memo[`is${curr}`] = function isGestureType(hotspot: Hotspot) {
      return index === hotspot.gesture;
    };
    return memo;
  },
  {},
);

export const actionType = Object.keys(ACTION_TYPES).reduce<
  Record<string, Matcher<Hotspot>>
>((memo, curr) => {
  const type = ACTION_TYPES[Number(curr)];
  memo[`is${type}`] = function isActionType(hotspot: Hotspot) {
    return Number(curr) === hotspot.type;
  };
  return memo;
}, {});

export function coversStage({
  rectTop,
  rectLeft,
  rectBottom,
  rectRight,
}: Hotspot) {
  return (
    rectTop === 0 &&
    rectLeft === 0 &&
    ((rectBottom === 0 && rectRight === 0) ||
      (rectBottom === 400 && rectRight === 640))
  );
}

export function hotspotRectMatchesPosition({
  top,
  left,
}: {
  top: number;
  left: number;
}): Matcher<Hotspot> {
  return (hotspot: Hotspot) => {
    if (coversStage(hotspot)) return true;
    const { rectTop, rectBottom, rectLeft, rectRight } = hotspot;
    if (
      top < Math.min(rectTop, rectBottom) ||
      top > Math.max(rectTop, rectBottom)
    )
      return false;
    if (Math.abs(rectRight - rectLeft) >= 3600) return true;
    const start = ((rectLeft % 3600) + 3600) % 3600;
    const end = ((rectRight % 3600) + 3600) % 3600;
    return start <= end
      ? left >= start && left <= end
      : left >= start || left <= end;
  };
}
