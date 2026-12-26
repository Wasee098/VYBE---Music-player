export const SMART_PLAYLIST_DEFS: Array<{
  id: string;
  name: string;
  description: string;
  rule: 'favorites' | 'recently-played' | 'most-played' | 'recently-added' | 'lossless-hq';
}> = [
  {
    id: 'smart-favorites',
    name: 'Favorites',
    description: 'Tracks you marked with a heart',
    rule: 'favorites',
  },
  {
    id: 'smart-recent',
    name: 'Recently Played',
    description: 'Your latest listening sessions',
    rule: 'recently-played',
  },
  {
    id: 'smart-most',
    name: 'Often Played',
    description: 'Ranked automatically by qualifying play count',
    rule: 'most-played',
  },
  {
    id: 'smart-added',
    name: 'Recently Added',
    description: 'Newest files in your local library',
    rule: 'recently-added',
  },
  {
    id: 'smart-hq',
    name: 'High-Resolution Local',
    description: 'Lossless and high-bitrate formats (FLAC, WAV, AAC)',
    rule: 'lossless-hq',
  },
];
