export const BUILD_STAMP = 'v2027.01.01-2143';

// Original fictional clubs and anime-inspired striker characters for Striker 5.
// Every name, look and trait here is original to this game.

export type Club = {
  id: string;
  name: string;
  short: string;
  league: string;
  rating: number;
  primary: string;   // kit shirt
  secondary: string; // kit trim / shorts
  accent: string;    // UI accent
  style: string;
};

export const CLUBS: Club[] = [
  { id: 'harbour', name: 'Harbour FC', short: 'HAR', league: 'NOVARA PREMIER', rating: 84, primary: '#16c784', secondary: '#0b2e22', accent: '#16c784', style: 'High press · relentless' },
  { id: 'comets', name: 'Royal Comets', short: 'ROY', league: 'CALIDIA DIVISION ONE', rating: 82, primary: '#7c5cff', secondary: '#1d1440', accent: '#a78bfa', style: 'Counter-attack · clinical' },
  { id: 'ironbridge', name: 'Ironbridge', short: 'IRN', league: 'VESPERA SUPERLIGA', rating: 80, primary: '#f59e0b', secondary: '#2a1a05', accent: '#f59e0b', style: 'Physical · set-piece threat' },
  { id: 'neon', name: 'Neon Wolves', short: 'NEO', league: 'MIDNIGHT LEAGUE', rating: 83, primary: '#ff2e88', secondary: '#160a24', accent: '#ff2e88', style: 'Street flair · fearless' },
  { id: 'glacier', name: 'Glacier City', short: 'GLA', league: 'AURORA PREMIER', rating: 81, primary: '#38bdf8', secondary: '#082f49', accent: '#38bdf8', style: 'Ice-cold passing · patient' },
  { id: 'crimson', name: 'Crimson Ronin', short: 'CRI', league: 'SHOGUN CUP', rating: 85, primary: '#e11d48', secondary: '#1f0a12', accent: '#fb7185', style: 'One-strike finishing · ruthless' },
];

export type HairStyle = 'spiky' | 'long' | 'mohawk' | 'bun' | 'curly' | 'swept' | 'buzz' | 'twin';

export type Character = {
  id: string;
  name: string;
  title: string;      // egoist-style epithet, original
  role: string;       // natural role
  number: number;
  hair: string;
  hairStyle: HairStyle;
  skin: string;
  pace: number;
  shot: number;
  pass: number;
  tackle: number;
  flair: number;
  quote: string;
};

export const CHARACTERS: Character[] = [
  { id: 'renji', name: 'Renji Volt', title: 'THE DEVOURER', role: 'FWD', number: 9, hair: '#1e3a8a', hairStyle: 'spiky', skin: '#f2c9a0', pace: 88, shot: 92, pass: 74, tackle: 55, flair: 90, quote: 'Feed me the ball. I finish the story.' },
  { id: 'sora', name: 'Sora Blaze', title: 'CRIMSON COMET', role: 'FWD', number: 11, hair: '#dc2626', hairStyle: 'swept', skin: '#e8b08a', pace: 95, shot: 85, pass: 78, tackle: 48, flair: 94, quote: 'Catch me if your pride can keep up.' },
  { id: 'kaito', name: 'Kaito Frost', title: 'THE PUPPETEER', role: 'MID', number: 10, hair: '#e5e7eb', hairStyle: 'long', skin: '#f6d7b8', pace: 76, shot: 80, pass: 96, tackle: 62, flair: 88, quote: 'Every pass I play is a trap you walk into.' },
  { id: 'daichi', name: 'Daichi Stone', title: 'THE WALL', role: 'DEF', number: 4, hair: '#111827', hairStyle: 'buzz', skin: '#c98a5e', pace: 68, shot: 58, pass: 70, tackle: 95, flair: 40, quote: 'You shall not pass. Literally.' },
  { id: 'yuna', name: 'Yuna Storm', title: 'LIGHTNING EMPRESS', role: 'MID', number: 8, hair: '#a855f7', hairStyle: 'twin', skin: '#f2c9a0', pace: 91, shot: 82, pass: 87, tackle: 66, flair: 92, quote: 'Blink and the goal is already mine.' },
  { id: 'go', name: 'Go Titan', title: 'THE JUGGERNAUT', role: 'GK', number: 1, hair: '#f59e0b', hairStyle: 'mohawk', skin: '#8a5a3b', pace: 60, shot: 45, pass: 68, tackle: 84, flair: 35, quote: 'This goal is my kingdom.' },
  { id: 'hiro', name: 'Hiro Phantom', title: 'THE GHOST', role: 'FWD', number: 7, hair: '#0ea5e9', hairStyle: 'curly', skin: '#e8b08a', pace: 93, shot: 88, pass: 72, tackle: 50, flair: 96, quote: 'You cannot mark what you cannot see.' },
  { id: 'mika', name: 'Mika Venom', title: 'SILENT ASSASSIN', role: 'DEF', number: 3, hair: '#16a34a', hairStyle: 'bun', skin: '#f6d7b8', pace: 84, shot: 66, pass: 82, tackle: 90, flair: 70, quote: 'One touch. One tackle. Game over.' },
  { id: 'tetsu', name: 'Tetsu Gear', title: 'THE ENGINE', role: 'MID', number: 6, hair: '#6b7280', hairStyle: 'spiky', skin: '#c98a5e', pace: 79, shot: 74, pass: 90, tackle: 85, flair: 64, quote: 'I never stop running. Neither should you.' },
  { id: 'aki', name: 'Aki Mirage', title: 'THE ILLUSIONIST', role: 'MID', number: 14, hair: '#ec4899', hairStyle: 'long', skin: '#f2c9a0', pace: 87, shot: 78, pass: 91, tackle: 58, flair: 97, quote: 'Was that a pass? Or was it a promise?' },
  { id: 'ryu', name: 'Ryu Fang', title: 'WILD BEAST', role: 'FWD', number: 19, hair: '#65a30d', hairStyle: 'mohawk', skin: '#8a5a3b', pace: 90, shot: 90, pass: 60, tackle: 72, flair: 82, quote: 'I hunt goals. That is all.' },
  { id: 'nami', name: 'Nami Guard', title: 'THE SENTINEL', role: 'GK', number: 21, hair: '#0d9488', hairStyle: 'bun', skin: '#e8b08a', pace: 66, shot: 40, pass: 76, tackle: 88, flair: 45, quote: 'Shoot. I dare you.' },
];

export type Formation = { id: string; name: string; slots: Array<{ role: string; x: number; y: number }> };

// Slot coordinates are in pitch space (960x540), attacking left -> right.
export const FORMATIONS: Formation[] = [
  {
    id: '211', name: '2-1-1 · BALANCED',
    slots: [
      { role: 'GK', x: 52, y: 270 },
      { role: 'DEF', x: 205, y: 145 },
      { role: 'DEF', x: 205, y: 395 },
      { role: 'MID', x: 355, y: 270 },
      { role: 'FWD', x: 445, y: 270 },
    ],
  },
  {
    id: '121', name: '1-2-1 · ATTACKING',
    slots: [
      { role: 'GK', x: 52, y: 270 },
      { role: 'DEF', x: 215, y: 270 },
      { role: 'MID', x: 340, y: 150 },
      { role: 'MID', x: 340, y: 390 },
      { role: 'FWD', x: 455, y: 270 },
    ],
  },
  {
    id: '22', name: '2-2 · TWIN STRIKERS',
    slots: [
      { role: 'GK', x: 52, y: 270 },
      { role: 'DEF', x: 205, y: 150 },
      { role: 'DEF', x: 205, y: 390 },
      { role: 'FWD', x: 420, y: 175 },
      { role: 'FWD', x: 420, y: 365 },
    ],
  },
];

export type Difficulty = 'AMATEUR' | 'PRO' | 'WORLD CLASS';

export const DIFFICULTY_SETTINGS: Record<Difficulty, {
  aiSpeed: number; aiTackle: number; aiShotError: number; gkReaction: number; aiPassChance: number; label: string;
}> = {
  'AMATEUR': { aiSpeed: 104, aiTackle: 0.55, aiShotError: 62, gkReaction: 0.45, aiPassChance: 0.25, label: 'Learn the ropes' },
  'PRO': { aiSpeed: 122, aiTackle: 1.05, aiShotError: 38, gkReaction: 0.68, aiPassChance: 0.5, label: 'A real contest' },
  'WORLD CLASS': { aiSpeed: 140, aiTackle: 1.6, aiShotError: 20, gkReaction: 0.85, aiPassChance: 0.7, label: 'Egoists only' },
};

export type MatchConfig = {
  homeClub: Club;
  awayClub: Club;
  formation: Formation;
  homeSquad: Character[]; // exactly 5, in formation-slot order
  awaySquad: Character[]; // exactly 5
  difficulty: Difficulty;
  mode: string;
  gameMode: GameMode;
  weather: Weather;
  archetype: Archetype;
  levelBoost: number; // progression attribute boost applied to home squad
};

export type GameMode = 'QUICK' | 'PENALTIES' | 'SURVIVAL' | 'LAST MINUTE' | 'TOURNAMENT' | 'CAREER';
export type Weather = 'CLEAR' | 'RAIN' | 'FOG';
export type Archetype = 'DEVOURER' | 'PLAYMAKER' | 'WALL' | 'PHANTOM';

export const GAME_MODES: Array<{ id: GameMode; name: string; desc: string }> = [
  { id: 'QUICK', name: 'QUICK MATCH', desc: '2-minute 5v5 vs AI' },
  { id: 'PENALTIES', name: 'PENALTY SHOOTOUT', desc: '5 rounds · shoot & save' },
  { id: 'SURVIVAL', name: 'SURVIVAL', desc: 'Goals add time · waves get faster' },
  { id: 'LAST MINUTE', name: 'LAST-MINUTE CHALLENGE', desc: '0–1 down · 60 seconds · score twice' },
  { id: 'TOURNAMENT', name: 'TOURNAMENT', desc: 'QF → SF → Final vs AI clubs' },
  { id: 'CAREER', name: 'CAREER LITE', desc: 'Season fixtures, table & XP' },
];

export const ARCHETYPES: Array<{ id: Archetype; desc: string; pace: number; shot: number; pass: number; tackle: number }> = [
  { id: 'DEVOURER', desc: '+SHOT +PACE', pace: 4, shot: 7, pass: 0, tackle: 0 },
  { id: 'PLAYMAKER', desc: '+PASS +FLAIR', pace: 2, shot: 0, pass: 8, tackle: 0 },
  { id: 'WALL', desc: '+TACKLE +PACE', pace: 2, shot: 0, pass: 2, tackle: 8 },
  { id: 'PHANTOM', desc: '+PACE +FLAIR', pace: 8, shot: 3, pass: 0, tackle: 0 },
];


export type CameraMode = 'BROADCAST' | 'CLOSE' | 'BEHIND';
export type QualityMode = 'HIGH' | 'BALANCED' | 'PERFORMANCE';
export type GameSettings = {
  camera: CameraMode; quality: QualityMode; minimap: boolean; volume: number;
};
export const DEFAULT_SETTINGS: GameSettings = {
  camera: 'BROADCAST', quality: 'BALANCED', minimap: true, volume: 0.9,
};
