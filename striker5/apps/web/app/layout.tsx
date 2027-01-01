import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'STRIKER 5 — Football, Reimagined', description: 'Arcade 5v5 football. Build your squad. Own the pitch.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
