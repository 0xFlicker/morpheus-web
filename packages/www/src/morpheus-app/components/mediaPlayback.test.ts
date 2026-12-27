import { describe, expect, it, vi } from 'vitest';

import {
  mediaSourceFailed,
  startMediaPlayback,
  type PlayableMedia,
} from 'morpheus/casts/components/mediaPlayback';

describe('media autoplay recovery', () => {
  it('recognizes a failed source list before hydration, without treating initial selection as an error', () => {
    const media = {
      currentSrc: '',
      error: null,
      networkState: 3,
      NETWORK_NO_SOURCE: 3,
    } as const;
    expect(mediaSourceFailed(media)).toBe(false);
    expect(mediaSourceFailed({ ...media, currentSrc: '/part.ogg' })).toBe(true);
    expect(
      mediaSourceFailed({ ...media, currentSrc: '/part.mp3', networkState: 2 }),
    ).toBe(false);
  });

  it('reports playback that starts successfully', async () => {
    const media: PlayableMedia = {
      play: vi.fn().mockResolvedValue(undefined),
    };

    await expect(startMediaPlayback(media)).resolves.toBe('started');
  });

  it('reports browser-policy failures as blocked without logging an error', async () => {
    const blocked = new DOMException(
      'play() failed because the user did not interact',
      'NotAllowedError',
    );
    const media: PlayableMedia = {
      play: vi.fn().mockRejectedValue(blocked),
    };
    const reportError = vi.fn();

    await expect(startMediaPlayback(media, reportError)).resolves.toBe(
      'blocked',
    );
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports unexpected playback failures and keeps them distinct from autoplay blocking', async () => {
    const failure = new Error('decoder exploded');
    const media: PlayableMedia = {
      play: vi.fn().mockRejectedValue(failure),
    };
    const reportError = vi.fn();

    await expect(startMediaPlayback(media, reportError)).resolves.toBe(
      'failed',
    );
    expect(reportError).toHaveBeenCalledWith('Video play failed:', failure);
  });
});
