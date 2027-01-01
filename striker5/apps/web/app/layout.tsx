import type { Metadata, Viewport } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'STRIKER 5 — Football, Reimagined', description: 'Arcade 5v5 football. Build your squad. Own the pitch.' };
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false,
  viewportFit: 'cover',
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
