import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@striker5/game-core', '@striker5/db'],
  async headers() {
    // HTML must never be served stale (iOS Safari cache) so a new deploy
    // is visible immediately; hashed /_next/static assets stay immutable.
    const noStore = [{ key: 'Cache-Control', value: 'no-store, must-revalidate' }];
    return [
      { source: '/', headers: noStore },
      { source: '/play', headers: noStore },
    ];
  },
};
export default nextConfig;
