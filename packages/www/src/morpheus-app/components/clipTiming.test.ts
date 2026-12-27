import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipTiming, observeClip } from 'morpheus/casts/components/clipTiming';

class Clip extends EventTarget {
  currentTime = 0;
  duration = 5;
  playbackRate = 1;
  paused = false;
  seeking = false;
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('authored clip timing', () => {
  it('rounds to the native timescale and treats the authored last frame as inclusive', () => {
    expect(clipTiming({ startFrame: 12, endFrame: 35 }, 11.99)).toMatchObject({
      start: 1,
      end: 3,
    });
    expect(
      clipTiming({ startFrame: 16, endFrame: 5, actionAtEnd: -22 }, 10),
    ).toEqual({
      start: 1.6,
      end: undefined,
      loopFrom: 2.2,
    });
  });

  it('plays one drum sample even when no timeupdate arrives and does not complete twice', () => {
    vi.useFakeTimers();
    const media = new Clip();
    const complete = vi.fn();
    const stop = observeClip(
      media,
      clipTiming({ startFrame: 2, endFrame: 2 }, 4),
      complete,
    );
    expect(media.currentTime).toBe(0.5);
    // A stalled player is not done just because the wall clock advanced.
    vi.advanceTimersByTime(250);
    expect(complete).not.toHaveBeenCalled();
    media.currentTime = 0.75;
    vi.advanceTimersByTime(250);
    expect(complete).toHaveBeenCalledOnce();
    expect(media.paused).toBe(true);
    media.dispatchEvent(new Event('ended'));
    expect(complete).toHaveBeenCalledOnce();
    stop();
  });

  it('uses the movie end event to loop the full clip without advancing the scene', () => {
    const media = new Clip();
    const complete = vi.fn();
    const stop = observeClip(
      media,
      clipTiming({ looping: true }, 10),
      complete,
    );
    media.currentTime = media.duration;
    media.dispatchEvent(new Event('ended'));
    expect(media.currentTime).toBe(0);
    expect(media.play).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
    stop();
  });

  it('repeats only the tail after the first pass and cancels old completion events on replacement', () => {
    vi.useFakeTimers();
    const media = new Clip();
    const complete = vi.fn();
    const stop = observeClip(
      media,
      clipTiming({ startFrame: 16, endFrame: 34, actionAtEnd: -22 }, 10),
      complete,
    );
    media.currentTime = 3.5;
    media.dispatchEvent(new Event('seeked'));
    expect(media.currentTime).toBe(2.2);
    media.currentTime = 4;
    media.dispatchEvent(new Event('playing'));
    expect(media.currentTime).toBe(4);
    media.dispatchEvent(new Event('ended'));
    expect(media.currentTime).toBe(2.2);
    expect(media.play).toHaveBeenCalledTimes(2);
    stop();
    media.dispatchEvent(new Event('ended'));
    expect(media.play).toHaveBeenCalledTimes(2);
    expect(complete).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
