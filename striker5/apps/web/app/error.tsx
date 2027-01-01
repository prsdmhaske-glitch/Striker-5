'use client';

import { BUILD_STAMP } from '../components/matchData';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <h1 style={{ color: '#b8f34b', letterSpacing: 2 }}>STRIKER 5 HIT A SNAG</h1>
        <p>Build {BUILD_STAMP}. Tap reload — your squad and progress are saved on this device.</p>
        <button type="button" onClick={() => window.location.reload()}
          style={{ background: '#b8f34b', color: '#10170c', border: 0, padding: '14px 26px', fontWeight: 900, minHeight: 52 }}>
          RELOAD GAME
        </button>
        <div>
          <button type="button" onClick={reset}
            style={{ background: 'none', color: '#dce4dd', border: 0, padding: 14, fontWeight: 800 }}>
            TRY AGAIN WITHOUT RELOADING
          </button>
        </div>
      </div>
    </main>
  );
}
