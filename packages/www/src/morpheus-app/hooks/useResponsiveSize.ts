import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

const ORIGINAL_HEIGHT = 400;
const ORIGINAL_WIDTH = 640;
const ORIGINAL_ASPECT_RATIO = ORIGINAL_WIDTH / ORIGINAL_HEIGHT;

export type TouchControlsLayout = 'side' | 'bottom';

export interface ResponsiveSize {
  touchControls?: TouchControlsLayout;
  width: number;
  height: number;
  left: number;
  top: number;
}

function calculateSize(
  containerWidth: number,
  containerHeight: number,
): ResponsiveSize {
  let horizontalPadding = 0;
  let verticalPadding = 0;
  let width = containerWidth;
  let height = containerHeight;

  if (width / height > ORIGINAL_ASPECT_RATIO) {
    const widthOffset = width - height * ORIGINAL_ASPECT_RATIO;
    width -= widthOffset;
    horizontalPadding = widthOffset / 2;
  } else {
    const heightOffset = height - width / ORIGINAL_ASPECT_RATIO;
    height -= heightOffset;
    verticalPadding = heightOffset / 2;
  }

  return {
    width: Math.floor(width),
    height: Math.floor(height),
    left: Math.floor(horizontalPadding),
    top: Math.floor(verticalPadding),
  };
}

function getViewportSize(): { width: number; height: number } {
  if (typeof document === 'undefined') {
    return { width: 800, height: 600 };
  }
  return {
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
  };
}

function getAvailableSize(containerRef?: RefObject<HTMLElement | null>): {
  width: number;
  height: number;
} {
  const container = containerRef?.current;
  if (container && container.clientWidth > 0 && container.clientHeight > 0) {
    return {
      width: container.clientWidth,
      height: container.clientHeight,
    };
  }
  return getViewportSize();
}

export default function useResponsiveSize(
  containerRef?: RefObject<HTMLElement | null>,
  allowTouchControls = true,
): ResponsiveSize {
  const lastSize = useRef<{
    width: number;
    height: number;
    touchControls?: TouchControlsLayout;
  } | null>(null);

  // Server markup and the first client render must agree. Measure the
  // mounted stage before paint, including an explorer's smaller container.
  const [size, setSize] = useState(() => calculateSize(800, 600));

  useLayoutEffect(() => {
    const coarse = window.matchMedia?.('(pointer: coarse)');
    const updateSize = () => {
      const available = getAvailableSize(containerRef);
      const controls = allowTouchControls && coarse?.matches;
      const side =
        controls && available.width / available.height > ORIGINAL_ASPECT_RATIO;
      const layout = controls ? (side ? 'side' : 'bottom') : undefined;

      if (
        lastSize.current &&
        lastSize.current.width === available.width &&
        lastSize.current.height === available.height &&
        lastSize.current.touchControls === layout
      ) {
        return;
      }

      lastSize.current = { ...available, touchControls: layout };
      const size = calculateSize(available.width, available.height);
      // Keep the entire 640 x 400 hit area reachable. Use an existing gutter
      // when available, otherwise make room for one 46px control and padding.
      const needsSpace = controls && (side ? size.left : size.top) < 62;
      setSize({
        ...(!needsSpace
          ? size
          : calculateSize(
              Math.max(1, available.width - (side ? 62 : 0)),
              Math.max(1, available.height - (side ? 0 : 62)),
            )),
        touchControls: layout,
      });
    };

    updateSize();

    const container = containerRef?.current;
    let resizeObserver: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateSize);
      resizeObserver.observe(container);
    }
    coarse?.addEventListener('change', updateSize);
    window.addEventListener('resize', updateSize);
    return () => {
      resizeObserver?.disconnect();
      coarse?.removeEventListener('change', updateSize);
      window.removeEventListener('resize', updateSize);
    };
  }, [allowTouchControls, containerRef]);

  return size;
}
