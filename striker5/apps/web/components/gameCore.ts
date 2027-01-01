import { CHARACTERS, type Character, type Formation } from './matchData';

// Shared pitch constants, entity types and team-building helpers for the
// Striker 5 match engine (used by GameCanvas, SetupScreen and render).

export const W = 960;           // pitch-space width
export const H = 540;           // pitch-space height
export const VIEW_W = 960;      // canvas logical width
export const VIEW_H = 640;      // canvas logical height (stadium + pitch)
export const GOAL_TOP = H / 2 - 46;   // 92 sim units = 4.2m goal mouth
export const GOAL_BOTTOM = H / 2 + 46;
// Coordinated scale: 21.8 sim units = 1 metre, so the 960x540 sim pitch
// renders as a 44x25m futsal/5v5 arena and 1.9m players are proportional.
export const SIM_PER_M = 21.8;
export const MATCH_SECONDS = 120;

export type Vec = { x: number; y: number };
export type Team = 'HOME' | 'AWAY';

export type Player = Vec & {
  vx: number; vy: number;
  px: number; py: number; rx: number; ry: number; // prev + interpolated render pos
  home: Vec;
  team: Team;
  role: string;
  char: Character;
  face: 1 | -1;
  runPhase: number;
  speedNow: number;
  kickT: number;
  tackleT: number;
  diveT: number;
  diveDir: number;
  celebrateT: number;
  skillT: number;
  lungeCd: number;
  animT: number;
  anim: string;
  heading: number; desiredHeading: number;
  shuffleT: number; stumbleT: number; reactT: number; touchSide: number;
};

export type Ball = Vec & {
  z: number; vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number; // interpolated render pos
  owner: Player | null;
  lastTouch: Team;
  shotBy: Team | null;
  spin: number;
  curve: number;
  trail: Array<{ x: number; y: number; z: number }>;
};

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

// Pitch-space -> screen-space perspective projection.
export function project(x: number, y: number): Vec & { s: number } {
  const t = clamp(y / H, 0, 1);
  const scaleX = 0.74 + t * 0.34;
  return {
    x: VIEW_W / 2 + (x - W / 2) * scaleX,
    y: 196 + Math.pow(t, 1.12) * 408,
    s: 0.62 + t * 0.55,
  };
}

export function makeTeam(team: Team, squad: Character[], formation: Formation): Player[] {
  return formation.slots.map((slot, i) => {
    const x = team === 'HOME' ? slot.x : W - slot.x;
    const char = squad[i] ?? CHARACTERS[i % CHARACTERS.length]!;
    return {
      x, y: slot.y, vx: 0, vy: 0, px: x, py: slot.y, rx: x, ry: slot.y,
      home: { x, y: slot.y },
      team, role: slot.role, char,
      face: team === 'HOME' ? 1 : -1,
      runPhase: Math.random() * Math.PI * 2,
      speedNow: 0, kickT: 0, tackleT: 0, diveT: 0, diveDir: 0,
      celebrateT: 0, skillT: 0, lungeCd: 0, animT: 0, anim: '',
      heading: team === 'HOME' ? 0 : Math.PI,
      desiredHeading: team === 'HOME' ? 0 : Math.PI,
      shuffleT: 0, stumbleT: 0, reactT: 0, touchSide: i % 2 ? 1 : -1,
    };
  });
}

export function pickAwaySquad(exclude: Set<string>): Character[] {
  const pool = CHARACTERS.filter((c) => !exclude.has(c.id));
  const wanted = ['GK', 'DEF', 'DEF', 'MID', 'FWD'];
  const picked: Character[] = [];
  for (const role of wanted) {
    const found = pool.find((c) => c.role === role && !picked.includes(c))
      ?? pool.find((c) => !picked.includes(c));
    if (found) picked.push(found);
  }
  return picked;
}
