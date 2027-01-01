// Local progression: XP/levels, achievements, daily challenge, tournament +
// career-lite state, local leaderboard. localStorage only.

export type MatchResult = {
  mode: string; homeClub: string; awayClub: string;
  home: number; away: number; goals: number; skills: number;
  cleanSheet: boolean; comeback: boolean; wave: number; penaltyWin: boolean;
};

export type Progress = {
  xp: number; matches: number; wins: number; goals: number;
  achievements: string[];
  daily: { date: string; challenge: string; done: boolean };
  weekly: { week: string; wins: number };
  tournament: { round: number; alive: boolean; champion: boolean };
  career: { fixture: number; points: number; played: number; table: Record<string, number> };
  leaderboard: Array<{ date: string; label: string; score: number }>;
};

const KEY = 'striker5-progress-v1';

export const ACHIEVEMENTS: Record<string, string> = {
  'first-goal': 'First Blood — score your first goal',
  'hat-trick': 'Hat-Trick Hero — 3 goals in a match',
  'clean-sheet': 'Locked Door — win with a clean sheet',
  'comeback': 'Never Dead — win after trailing',
  'skill-master': 'Showman — 8 skills in a match',
  'penalty-hero': 'Nerves of Steel — win a shootout',
  'survivor': 'Survivor — reach Survival wave 3',
  'champion': 'Champion — win the Tournament',
  'daily': 'Daily Devourer — complete a daily challenge',
};

export function todayKey(d = new Date()): string { return d.toISOString().slice(0, 10); }
export function weekKey(d = new Date()): string {
  const onejan = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - onejan.getTime()) / 86400000 + onejan.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${week}`;
}

export type DailyChallenge = { id: string; label: string; test: (r: MatchResult) => boolean };

export function dailyChallenge(date = todayKey()): DailyChallenge {
  let h = 0;
  for (const ch of date) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  const all: DailyChallenge[] = [
    { id: 'score3', label: 'Score 3+ goals in any match', test: (r) => r.goals >= 3 },
    { id: 'win2', label: 'Win a match by 2+ goals', test: (r) => r.home - r.away >= 2 },
    { id: 'skills5', label: 'Land 5+ skills in a match', test: (r) => r.skills >= 5 },
    { id: 'clean', label: 'Keep a clean sheet and win', test: (r) => r.cleanSheet && r.home > r.away },
    { id: 'anywin', label: 'Win any match today', test: (r) => r.home > r.away },
  ];
  return all[h % all.length]!;
}

export function defaultProgress(): Progress {
  return {
    xp: 0, matches: 0, wins: 0, goals: 0, achievements: [],
    daily: { date: todayKey(), challenge: dailyChallenge().id, done: false },
    weekly: { week: weekKey(), wins: 0 },
    tournament: { round: 0, alive: true, champion: false },
    career: { fixture: 0, points: 0, played: 0, table: {} },
    leaderboard: [],
  };
}

export function loadProgress(): Progress {
  if (typeof window === 'undefined') return defaultProgress();
  try {
    const raw = window.localStorage.getItem(KEY);
    const base = defaultProgress();
    if (!raw) return base;
    const parsed = { ...base, ...(JSON.parse(raw) as Partial<Progress>) } as Progress;
    if (parsed.daily.date !== todayKey()) parsed.daily = { date: todayKey(), challenge: dailyChallenge().id, done: false };
    if (parsed.weekly.week !== weekKey()) parsed.weekly = { week: weekKey(), wins: 0 };
    return parsed;
  } catch { return defaultProgress(); }
}

export function saveProgress(p: Progress) {
  try { window.localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

export const levelFromXp = (xp: number) => Math.floor(Math.sqrt(xp / 120)) + 1;
export const xpForLevel = (level: number) => (level - 1) * (level - 1) * 120;

export const UNLOCKS: Array<{ level: number; label: string }> = [
  { level: 2, label: 'Rainbow Flick skill' },
  { level: 3, label: 'Golden confetti celebration' },
  { level: 4, label: 'Beast Mode lasts longer' },
  { level: 5, label: 'LEGEND banner on goals' },
  { level: 7, label: '+2 squad attribute boost' },
];

export function applyResult(p: Progress, r: MatchResult) {
  const next: Progress = JSON.parse(JSON.stringify(p)) as Progress;
  const won = r.home > r.away;
  const drew = r.home === r.away;
  let xp = 40 + r.goals * 25 + r.skills * 4 + (won ? 90 : drew ? 35 : 0) + r.wave * 30;
  next.matches += 1;
  next.goals += r.goals;
  if (won) { next.wins += 1; next.weekly.wins += 1; }
  const earned: string[] = [];
  const grant = (id: string) => {
    if (!next.achievements.includes(id)) { next.achievements.push(id); earned.push(id); xp += 60; }
  };
  if (r.goals >= 1) grant('first-goal');
  if (r.goals >= 3) grant('hat-trick');
  if (r.cleanSheet && won) grant('clean-sheet');
  if (r.comeback && won) grant('comeback');
  if (r.skills >= 8) grant('skill-master');
  if (r.penaltyWin) grant('penalty-hero');
  if (r.wave >= 3) grant('survivor');
  let dailyDone = false;
  if (!next.daily.done && dailyChallenge(next.daily.date).test(r)) {
    next.daily.done = true; dailyDone = true; xp += 120; grant('daily');
  }
  if (r.mode === 'TOURNAMENT') {
    if (won) {
      if (next.tournament.round >= 2) {
        next.tournament = { round: 0, alive: true, champion: true };
        grant('champion'); xp += 250;
      } else { next.tournament.round += 1; next.tournament.alive = true; }
    } else {
      next.tournament = { round: 0, alive: true, champion: next.tournament.champion };
    }
  }
  if (r.mode === 'CAREER') {
    const pts = won ? 3 : drew ? 1 : 0;
    const oppPts = won ? 0 : drew ? 1 : 3;
    next.career.points += pts;
    next.career.played += 1;
    next.career.fixture = (next.career.fixture + 1) % 5;
    next.career.table[r.homeClub] = (next.career.table[r.homeClub] ?? 0) + pts;
    next.career.table[r.awayClub] = (next.career.table[r.awayClub] ?? 0) + oppPts;
  }
  next.xp += xp;
  const score = (r.home - r.away) * 100 + r.goals * 40 + r.skills * 5 + xp;
  next.leaderboard = [...next.leaderboard,
    { date: todayKey(), label: `${r.mode} · ${r.homeClub} ${r.home}–${r.away} ${r.awayClub}`, score },
  ].sort((a, b) => b.score - a.score).slice(0, 8);
  saveProgress(next);
  return { progress: next, xpEarned: xp, newAchievements: earned, dailyDone };
}
