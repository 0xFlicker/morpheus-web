import { describe, expect, it, vi } from 'vitest';
import { createMoviePlayback } from 'morpheus/casts/components/moviePlayback';

function fixture(loop = false) {
  const media = {
    currentTime: 0,
    ended: false,
    loop,
    play: vi.fn(async () => {
      if (media.ended) {
        media.currentTime = 0;
        media.ended = false;
      }
    }),
    pause: vi.fn(),
  };
  return { media, playback: createMoviePlayback(media), beforePlay: vi.fn() };
}

describe('movie completion across scene preparation', () => {
  it('holds the last frame through repeated playback requests while the next scene loads', async () => {
    const { media, playback, beforePlay } = fixture();
    await playback.play('scene-a:cast-1', beforePlay);
    media.currentTime = 7;
    media.ended = true;
    playback.complete();
    for (let i = 0; i < 5; i++) {
      expect(await playback.play('scene-a:cast-1', beforePlay)).toBe(
        'completed',
      );
    }
    expect(media.play).toHaveBeenCalledTimes(1);
    expect(beforePlay).toHaveBeenCalledTimes(1);
    expect(media.currentTime).toBe(7);
  });
  it('guards the ended property even before the completion event is delivered', async () => {
    const { media, playback, beforePlay } = fixture();
    await playback.play('a', beforePlay);
    media.ended = true;
    expect(await playback.play('a', beforePlay)).toBe('completed');
    expect(media.play).toHaveBeenCalledTimes(1);
  });
  it('completes a one-frame movie already at its end once per activation', async () => {
    const { media, beforePlay } = fixture();
    media.ended = true;
    const onComplete = vi.fn();
    const playback = createMoviePlayback(media, 0, onComplete);
    expect(await playback.play('button', beforePlay)).toBe('completed');
    expect(onComplete).toHaveBeenCalledOnce();
    expect(media.play).not.toHaveBeenCalled();
    playback.complete();
    await playback.play('button', beforePlay);
    playback.end();
    playback.complete();
    expect(onComplete).toHaveBeenCalledOnce();
    await playback.play('button', beforePlay);
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it('allows authored loops', async () => {
    const { media, playback, beforePlay } = fixture(true);
    await playback.play('a', beforePlay);
    media.ended = true;
    playback.complete();
    expect(await playback.play('a', beforePlay)).toBe('started');
    expect(media.play).toHaveBeenCalledTimes(2);
  });
  it('rewinds a retained movie when a different scene activates it', async () => {
    const { media, playback, beforePlay } = fixture();
    await playback.play('a', beforePlay);
    media.currentTime = 7;
    playback.complete();
    expect(await playback.play('b', beforePlay)).toBe('started');
    expect(media.currentTime).toBe(0);
  });
  it('allows re-entering the same scene after deactivation', async () => {
    const { media, playback, beforePlay } = fixture();
    await playback.play('a', beforePlay);
    media.currentTime = 7;
    playback.complete();
    playback.end();
    expect(await playback.play('a', beforePlay)).toBe('started');
    expect(media.currentTime).toBe(0);
    expect(media.pause).toHaveBeenCalledTimes(1);
  });
  it('seeks to the authored start when a clipped cast is reactivated', async () => {
    const { media, beforePlay } = fixture();
    const playback = createMoviePlayback(media, 2.5);
    await playback.play('a', beforePlay);
    media.currentTime = 8;
    playback.end();
    await playback.play('a', beforePlay);
    expect(media.currentTime).toBe(2.5);
  });

  it('distinguishes teardown from a decoder failure during a pending play', async () => {
    const { playback, media, beforePlay } = fixture();
    const pending = Promise.withResolvers<void>();
    media.play.mockReturnValueOnce(pending.promise);
    const result = playback.play('a', beforePlay);
    playback.end();
    pending.reject(new DOMException('interrupted by pause', 'AbortError'));
    expect(await result).toBe('cancelled');
  });

  it('keeps autoplay rejection retryable', async () => {
    const { media, playback, beforePlay } = fixture();
    media.play.mockRejectedValueOnce(
      new DOMException('blocked', 'NotAllowedError'),
    );
    expect(await playback.play('a', beforePlay)).toBe('blocked');
    expect(await playback.play('a', beforePlay)).toBe('started');
    expect(media.play).toHaveBeenCalledTimes(2);
  });
});
