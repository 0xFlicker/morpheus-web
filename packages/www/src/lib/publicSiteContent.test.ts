import { describe, expect, it } from 'vitest';

import {
  morpheusStory,
  publicDestinations,
  publicSiteSources,
  publicSocialLinks,
  studioStory,
} from './publicSiteContent';

describe('public site content', () => {
  it('records a known source for every historical paragraph', () => {
    const sourceIds = new Set(publicSiteSources.map((source) => source.id));

    for (const paragraph of [...studioStory, ...morpheusStory]) {
      expect(paragraph.sourceIds.length).toBeGreaterThan(0);
      for (const sourceId of paragraph.sourceIds) {
        expect(sourceIds.has(sourceId)).toBe(true);
      }
    }
  });

  it('publishes only real internal and secure external destinations', () => {
    expect(publicDestinations.map((destination) => destination.id)).toEqual([
      'web-game',
      'ios-app-store',
      'macos-download',
      'scene-explorer',
      'itch',
    ]);

    for (const destination of publicDestinations) {
      if (destination.external) {
        expect(new URL(destination.href).protocol).toBe('https:');
      } else {
        expect(destination.href.startsWith('/')).toBe(true);
      }
    }
  });

  it('omits unsupplied TestFlight and social channels', () => {
    expect(publicDestinations.map(({ id }) => id)).not.toContain('testflight');
    expect(publicSocialLinks).toHaveLength(0);
  });

  it('links iPhone and iPad players to Morpheus on the App Store', () => {
    expect(
      publicDestinations.find(({ id }) => id === 'ios-app-store'),
    ).toMatchObject({
      label: 'Play on iPhone and iPad',
      external: true,
      href: 'https://apps.apple.com/us/app/morpheus-is-it-a-dream/id6796532852',
    });
  });

  it('publishes the current macOS release as a download', () => {
    const macosDownload = publicDestinations.find(
      ({ id }) => id === 'macos-download',
    );

    expect(macosDownload).toMatchObject({
      eyebrow: 'Native · Version 1.0.1 (17)',
      external: true,
      href: 'https://ol0swvwh4hjeaxzf.public.blob.vercel-storage.com/downloads/Morpheus-1.0.1-17-macOS-da7607b.zip?download=1',
    });
  });
});
