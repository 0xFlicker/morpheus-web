import catalog from './catalog.json';

// Versioned authored-location groups. See docs/implementation/morpheus-discovery.md.
export const DISCOVERY_CATALOG_VERSION = 2;
// mapDigest identifies the approved groups shared with Swift. The inventory
// also covers the restored credit rolls, which add no discovery units.
export const DISCOVERY_MAP_DIGEST = catalog.inventoryMapDigest;

export const DISCOVERY_SECTION_IDS = [
  'ship',
  'voodoo',
  'harem',
  'waterfront',
  'carnival',
  'ending',
] as const;

export type DiscoverySectionId = (typeof DISCOVERY_SECTION_IDS)[number];

export const DISCOVERY_SECTION_LABELS: Readonly<
  Record<DiscoverySectionId, string>
> = {
  ship: 'Ship',
  voodoo: 'Island dream',
  harem: 'Palace dream',
  waterfront: 'Waterfront dream',
  carnival: 'Carnival dream',
  ending: 'Ending',
};

export const DISCOVERY_UNITS = catalog.units;
