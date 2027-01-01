import GameCanvas from '../../components/GameCanvas';

export const metadata = { title: 'STRIKER 5 — Play', description: 'Full-screen 5v5 football. Build your Egoist Five and devour the pitch.' };

// Dedicated full-screen gameplay route: no homepage nav, sidebar or footer.
export default async function PlayPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  const safeMode = (mode ?? 'QUICK MATCH').slice(0, 32).toUpperCase();
  return (
    <main className="play-route">
      <GameCanvas mode={safeMode} fullscreen />
    </main>
  );
}
