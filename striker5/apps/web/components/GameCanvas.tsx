'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ARCHETYPES, CHARACTERS, CLUBS, DIFFICULTY_SETTINGS, FORMATIONS, GAME_MODES,
  type Archetype, type Character, type Club, type Difficulty, type Formation,
  type GameMode, type MatchConfig, type Weather,
} from './matchData';
import {
  ACHIEVEMENTS, UNLOCKS, applyResult, dailyChallenge, levelFromXp, loadProgress,
  xpForLevel, type MatchResult, type Progress,
} from './progression';
import { SoundEngine } from './sound';

// ---------------------------------------------------------------------------
// Striker 5 match engine: canvas 2.5D stadium, animated original anime-style
// striker characters, analogue controls and generated WebAudio sound.
// ---------------------------------------------------------------------------

const W = 960;           // pitch-space width
const H = 540;           // pitch-space height
const VIEW_W = 960;      // canvas logical width
const VIEW_H = 640;      // canvas logical height (stadium + pitch)
const GOAL_TOP = H / 2 - 64;
const GOAL_BOTTOM = H / 2 + 64;
const MATCH_SECONDS = 120;

type Vec = { x: number; y: number };
type Team = 'HOME' | 'AWAY';

type Player = Vec & {
  vx: number; vy: number;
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
};

type Ball = Vec & {
  z: number; vx: number; vy: number; vz: number;
  owner: Player | null;
  lastTouch: Team;
  shotBy: Team | null;
  spin: number;
  curve: number;
  trail: Array<{ x: number; y: number; z: number }>;
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

// Pitch-space -> screen-space perspective projection.
function project(x: number, y: number): Vec & { s: number } {
  const t = clamp(y / H, 0, 1);
  const scaleX = 0.74 + t * 0.34;
  return {
    x: VIEW_W / 2 + (x - W / 2) * scaleX,
    y: 196 + Math.pow(t, 1.12) * 408,
    s: 0.62 + t * 0.55,
  };
}

function makeTeam(team: Team, squad: Character[], formation: Formation): Player[] {
  return formation.slots.map((slot, i) => {
    const x = team === 'HOME' ? slot.x : W - slot.x;
    const char = squad[i] ?? CHARACTERS[i % CHARACTERS.length]!;
    return {
      x, y: slot.y, vx: 0, vy: 0,
      home: { x, y: slot.y },
      team, role: slot.role, char,
      face: team === 'HOME' ? 1 : -1,
      runPhase: Math.random() * Math.PI * 2,
      speedNow: 0, kickT: 0, tackleT: 0, diveT: 0, diveDir: 0,
      celebrateT: 0, skillT: 0, lungeCd: 0, animT: 0, anim: '',
    };
  });
}

function pickAwaySquad(exclude: Set<string>): Character[] {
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

// ============================ SETUP SCREEN ============================

function ClubCard({ club, selected, disabled, onPick, label }: {
  club: Club; selected: boolean; disabled?: boolean; onPick: () => void; label: string;
}) {
  return (
    <button
      type="button"
      className={`club-pick${selected ? ' picked' : ''}`}
      style={{ ['--club' as string]: club.accent }}
      disabled={disabled}
      onClick={onPick}
      aria-pressed={selected}
    >
      <span className="club-pick-crest" style={{ background: club.primary, color: club.secondary }}>{club.short}</span>
      <span className="club-pick-info">
        <b>{club.name}</b>
        <small>{club.league}</small>
        <small className="club-pick-style">{club.style}</small>
      </span>
      <span className="club-pick-ovr"><small>OVR</small><b>{club.rating}</b></span>
      {selected && <span className="club-pick-tag">{label}</span>}
    </button>
  );
}

function SetupScreen({ mode, sound, progress, onStart, onExit }: {
  mode: string;
  sound: SoundEngine;
  progress: Progress;
  onStart: (cfg: MatchConfig) => void;
  onExit: () => void;
}) {
  const [homeClub, setHomeClub] = useState<Club>(CLUBS[0]!);
  const [awayClub, setAwayClub] = useState<Club>(CLUBS[1]!);
  const [formation, setFormation] = useState<Formation>(FORMATIONS[0]!);
  const [difficulty, setDifficulty] = useState<Difficulty>('PRO');
  const [squadIds, setSquadIds] = useState<string[]>(['go', 'daichi', 'mika', 'kaito', 'renji']);
  const [gameMode, setGameMode] = useState<GameMode>('QUICK');
  const [weather, setWeather] = useState<Weather>('CLEAR');
  const [archetype, setArchetype] = useState<Archetype>('DEVOURER');
  const level = levelFromXp(progress.xp);
  const daily = dailyChallenge();

  const toggleChar = (id: string) => {
    sound.unlock(); sound.click();
    setSquadIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  };

  const squad = squadIds
    .map((id) => CHARACTERS.find((c) => c.id === id))
    .filter((c): c is Character => Boolean(c));
  const ready = squad.length === 5;

  const start = () => {
    if (!ready) return;
    sound.unlock(); sound.click();
    onStart({
      homeClub, awayClub, formation, difficulty, mode, gameMode, weather, archetype,
      levelBoost: Math.min(6, level - 1) + (level >= 7 ? 2 : 0),
      homeSquad: squad,
      awaySquad: pickAwaySquad(new Set(squadIds)),
    });
    window.setTimeout(() => document.getElementById('match')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  return (
    <section className="game-shell setup-shell" aria-label="Match setup">
      <div className="game-head">
        <div>
          <small>{mode} · TEAM SELECTION</small>
          <h2>BUILD YOUR <span>EGOIST FIVE</span></h2>
        </div>
        <button type="button" className="ghost-btn" onClick={onExit}>EXIT</button>
      </div>

      <div className="progress-panel">
        <div className="progress-main">
          <b>LEVEL {level}</b>
          <span className="hud-track progress-track">
            <i className="hud-fill" style={{ width: `${Math.min(100, ((progress.xp - xpForLevel(level)) / Math.max(1, xpForLevel(level + 1) - xpForLevel(level))) * 100)}%` }} />
          </span>
          <small>{progress.xp} XP · {progress.wins}W / {progress.matches} matches · {progress.goals} goals</small>
        </div>
        <div className="progress-meta">
          <span>🎯 Daily: {daily.label} {progress.daily.done ? '✅ done' : '(+120 XP)'}</span>
          <span>🏆 Weekly wins: {progress.weekly.wins} · Tournament: {progress.tournament.champion ? 'CHAMPION 👑 · ' : ''}{['Quarter-final', 'Semi-final', 'FINAL'][progress.tournament.round]}</span>
          <span>📈 Career: {progress.career.points} pts · fixture {progress.career.fixture + 1}/5 · Achievements {progress.achievements.length}/{Object.keys(ACHIEVEMENTS).length}</span>
          {Object.keys(progress.career.table).length > 0 && (
            <span>📋 Table: {Object.entries(progress.career.table).sort((a, b) => b[1] - a[1]).map(([club, pts]) => `${club} ${pts}`).join(' · ')}</span>
          )}
          <span>🔓 Next unlock: {UNLOCKS.find((u) => level < u.level)?.label ?? 'All unlocked'} {UNLOCKS.find((u) => level < u.level) ? `(Lv ${UNLOCKS.find((u) => level < u.level)!.level})` : ''}</span>
        </div>
        {progress.leaderboard.length > 0 && (
          <div className="progress-board">
            <b>LOCAL LEADERBOARD</b>
            {progress.leaderboard.slice(0, 3).map((e, i) => (
              <span key={i}>{i + 1}. {e.label} · {e.score}</span>
            ))}
          </div>
        )}
      </div>

      <h3 className="setup-title">GAME MODE</h3>
      <div className="mode-pick-grid">
        {GAME_MODES.map((m) => (
          <button key={m.id} type="button" className={`mode-pick${gameMode === m.id ? ' mode-pick-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setGameMode(m.id); }}>
            <b>{m.name}</b><small>{m.desc}</small>
          </button>
        ))}
        <div className="mode-pick mode-pick-soon" aria-disabled="true">
          <b>ONLINE MULTIPLAYER</b><small>Next phase — needs realtime servers, not faked here</small>
        </div>
      </div>
      <div className="chip-row setup-env-row">
        {(['CLEAR', 'RAIN', 'FOG'] as Weather[]).map((w) => (
          <button key={w} type="button" className={`chip${weather === w ? ' chip-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setWeather(w); }}>
            {w === 'CLEAR' ? '☀ CLEAR' : w === 'RAIN' ? '🌧 RAIN · slippery' : '🌫 FOG · low visibility'}
          </button>
        ))}
        {ARCHETYPES.map((a) => (
          <button key={a.id} type="button" className={`chip${archetype === a.id ? ' chip-on' : ''}`}
            onClick={() => { sound.unlock(); sound.click(); setArchetype(a.id); }}>
            {a.id}<small>{a.desc}</small>
          </button>
        ))}
      </div>

      <div className="setup-grid">
        <div className="setup-col">
          <h3 className="setup-title">1 · YOUR CLUB</h3>
          <div className="club-pick-list">
            {CLUBS.map((c) => (
              <ClubCard key={c.id} club={c} label="YOU" selected={homeClub.id === c.id}
                onPick={() => { sound.unlock(); sound.click(); setHomeClub(c); if (awayClub.id === c.id) setAwayClub(CLUBS.find((x) => x.id !== c.id)!); }} />
            ))}
          </div>
        </div>
        <div className="setup-col">
          <h3 className="setup-title">2 · OPPONENT</h3>
          <div className="club-pick-list">
            {CLUBS.map((c) => (
              <ClubCard key={c.id} club={c} label="CPU" selected={awayClub.id === c.id} disabled={homeClub.id === c.id}
                onPick={() => { sound.unlock(); sound.click(); setAwayClub(c); }} />
            ))}
          </div>
        </div>
        <div className="setup-col setup-col-wide">
          <h3 className="setup-title">3 · FORMATION &amp; DIFFICULTY</h3>
          <div className="chip-row">
            {FORMATIONS.map((f) => (
              <button key={f.id} type="button" className={`chip${formation.id === f.id ? ' chip-on' : ''}`}
                onClick={() => { sound.unlock(); sound.click(); setFormation(f); }}>{f.name}</button>
            ))}
          </div>
          <div className="chip-row">
            {(Object.keys(DIFFICULTY_SETTINGS) as Difficulty[]).map((d) => (
              <button key={d} type="button" className={`chip${difficulty === d ? ' chip-on' : ''}`}
                onClick={() => { sound.unlock(); sound.click(); setDifficulty(d); }}>
                {d}<small>{DIFFICULTY_SETTINGS[d].label}</small>
              </button>
            ))}
          </div>
          <div className="setup-versus">
            <span style={{ color: homeClub.accent }}>{homeClub.name}</span>
            <b>VS</b>
            <span style={{ color: awayClub.accent }}>{awayClub.name}</span>
          </div>
          <p className="setup-note">
            Pick exactly 5 strikers below — the order you tap them fills the formation slots
            ({formation.slots.map((s) => s.role).join(' · ')}).
          </p>
        </div>
      </div>

      <h3 className="setup-title">4 · YOUR STARTING FIVE <span className="setup-count">{squad.length}/5</span></h3>
      <div className="char-grid">
        {CHARACTERS.map((c) => {
          const idx = squadIds.indexOf(c.id);
          const picked = idx >= 0;
          return (
            <button key={c.id} type="button" onClick={() => toggleChar(c.id)} aria-pressed={picked}
              className={`char-card${picked ? ' char-picked' : ''}${!picked && squadIds.length >= 5 ? ' char-dim' : ''}`}>
              {picked && <span className="char-slot">{formation.slots[idx]?.role ?? ''}</span>}
              <span className="char-avatar" style={{ background: `linear-gradient(160deg, ${c.hair} 0 42%, ${c.skin} 43% 100%)` }}>
                <b>{c.number}</b>
              </span>
              <b className="char-name">{c.name}</b>
              <small className="char-title">{c.title} · {c.role}</small>
              <span className="char-stats">
                <i>PAC {c.pace}</i><i>SHO {c.shot}</i><i>PAS {c.pass}</i><i>FLR {c.flair}</i>
              </span>
              <small className="char-quote">“{c.quote}”</small>
            </button>
          );
        })}
      </div>

      <div className="setup-actions">
        <button type="button" className="primary-btn kickoff-btn" disabled={!ready} onClick={start}>
          {ready ? '⚽ KICK OFF' : `PICK ${5 - squad.length} MORE`}
        </button>
        <span className="setup-controls-hint">
          Joystick / WASD move · hold SHOOT to charge · PASS aims with your movement · SKILL to burst past · SHIFT sprint
        </span>
      </div>
    </section>
  );
}

// ============================ MATCH ============================

type Actions = {
  pass: () => void; through: () => void; skill: () => void; switchPlayer: () => void;
  shootDown: () => void; shootUp: () => void; restart: () => void; finesse: () => void;
};

type Rewards = { xpEarned: number; newAchievements: string[]; dailyDone: boolean } | null;
type PostStats = {
  shots: number; passes: number; skills: number; possession: number;
  ratings: Array<{ name: string; rating: number }>; mvp: string;
  highlights: string[]; wave: number;
};

function Match({ config, sound, muted, onToggleMute, onExit, onChangeTeams, onRematch, onFinish, onNextMatch, nextLabel }: {
  config: MatchConfig;
  sound: SoundEngine;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onChangeTeams: () => void;
  onRematch: () => void;
  onFinish: (r: MatchResult) => Rewards;
  onNextMatch: () => void;
  nextLabel: string | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef({ x: 0, y: 0, sprint: false });
  const keysRef = useRef<Set<string>>(new Set());
  const actionsRef = useRef<Actions | null>(null);
  const pausedRef = useRef(false);
  const [score, setScore] = useState({ home: 0, away: 0 });
  const [seconds, setSeconds] = useState(MATCH_SECONDS);
  const [message, setMessage] = useState('Kick-off! Devour the pitch.');
  const [banner, setBanner] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [finished, setFinished] = useState(false);
  const [charge, setCharge] = useState(0);
  const [stamina, setStamina] = useState(1);
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0, active: false });
  const [beast, setBeast] = useState(0);
  const [beastOn, setBeastOn] = useState(false);
  const [momentum, setMomentum] = useState(0);
  const [clutch, setClutch] = useState(false);
  const [liveStats, setLiveStats] = useState({ shots: 0, passes: 0, skills: 0, possession: 50 });
  const [rewards, setRewards] = useState<Rewards>(null);
  const [postStats, setPostStats] = useState<PostStats | null>(null);
  const [commentary, setCommentary] = useState('🎙 The stadium is electric tonight!');
  const joyPointer = useRef<number | null>(null);

  const setPausedBoth = (p: boolean) => { pausedRef.current = p; setPaused(p); };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = VIEW_W * dpr;
    canvas.height = VIEW_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const diff = DIFFICULTY_SETTINGS[config.difficulty];
    const arch = ARCHETYPES.find((a) => a.id === config.archetype) ?? ARCHETYPES[0]!;
    const boostedSquad = config.homeSquad.map((c) => ({
      ...c,
      pace: Math.min(99, c.pace + arch.pace + config.levelBoost),
      shot: Math.min(99, c.shot + arch.shot + config.levelBoost),
      pass: Math.min(99, c.pass + arch.pass + config.levelBoost),
      tackle: Math.min(99, c.tackle + arch.tackle + config.levelBoost),
      flair: Math.min(99, c.flair + (config.archetype === 'PHANTOM' || config.archetype === 'PLAYMAKER' ? 6 : 0)),
    }));
    const isPens = config.gameMode === 'PENALTIES';
    const startSeconds = config.gameMode === 'SURVIVAL' ? 90 : config.gameMode === 'LAST MINUTE' ? 60 : MATCH_SECONDS;
    let home = makeTeam('HOME', boostedSquad, config.formation);
    let away = makeTeam('AWAY', config.awaySquad, FORMATIONS[0]!);
    let controlled = 4;
    let ball: Ball = {
      x: W / 2, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
      owner: home[4] ?? null, lastTouch: 'HOME', shotBy: null, spin: 0, curve: 0, trail: [],
    };
    let homeScore = 0;
    let awayScore = config.gameMode === 'LAST MINUTE' ? 1 : 0;
    let timeLeft = startSeconds;
    let finishedGame = false;
    let celebrate = 0;          // seconds of goal celebration remaining
    let celebrateTeam: Team = 'HOME';
    let chargePower = -1;       // -1 = not charging
    let staminaVal = 1;
    let skillCd = 0;
    let aiPassTimer = 2;
    let bannerTimer = 0;
    let confetti: Array<{ x: number; y: number; vx: number; vy: number; c: string; r: number }> = [];
    // --- arcade systems state ---
    let beastMeter = 0;
    let beastT = 0;
    let momentumVal = 0;
    let clutchOn = false;
    let wave = 1;
    let trailed = awayScore > homeScore;
    let finishedReported = false;
    const stats = { shots: 0, passes: 0, skills: 0, possHome: 0, possTotal: 0 };
    const playerStats = new Map<string, { goals: number; shots: number; passes: number; tackles: number; skills: number }>();
    const highlights: string[] = [];
    const tendencies = { sprint: 0, skill: 0, passUp: 0, passDown: 0, shotUp: 0, shotDown: 0, play: 0 };
    const skillCds: Record<string, number> = {};
    // replay ring buffer (positions sampled every 0.1s, ~6s)
    type Snap = { ball: { x: number; y: number; z: number }; home: Array<{ x: number; y: number; face: 1 | -1 }>; away: Array<{ x: number; y: number; face: 1 | -1 }> };
    let snapshots: Snap[] = [];
    let snapTimer = 0;
    let replay: { frames: Snap[]; t: number } | null = null;
    // penalty shootout state
    const pens = { round: 0, home: 0, away: 0, phase: 'aim' as 'aim' | 'flight' | 'aiAim' | 'aiFlight' | 'done', timer: 0, dive: 0, aiTarget: 0, sudden: false };
    const rainDrops = Array.from({ length: 170 }, () => ({ x: Math.random() * VIEW_W, y: Math.random() * VIEW_H, v: 620 + Math.random() * 380 }));
    const clockLabel = () => `${Math.floor(Math.max(0, timeLeft) / 60)}:${String(Math.ceil(Math.max(0, timeLeft)) % 60).padStart(2, '0')}`;
    const commentate = (line: string) => setCommentary(`🎙 ${line}`);
    const addHighlight = (label: string) => { highlights.push(`${clockLabel()} ${label}`); };
    const pStat = (name: string) => {
      let v = playerStats.get(name);
      if (!v) { v = { goals: 0, shots: 0, passes: 0, tackles: 0, skills: 0 }; playerStats.set(name, v); }
      return v;
    };
    const addBeast = (amt: number) => {
      if (beastT > 0) return;
      beastMeter = clamp(beastMeter + amt, 0, 1);
      if (beastMeter >= 1) {
        beastT = config.levelBoost >= 3 ? 16 : 12;
        beastMeter = 1;
        showBanner('🔥 BEAST MODE 🔥', 1.6);
        commentate('BEAST MODE ACTIVATED! The crowd is losing its mind!');
        sound.beast();
      }
      setBeast(beastMeter);
    };
    const addMomentum = (amt: number) => {
      momentumVal = clamp(momentumVal + amt, -50, 50);
      setMomentum(momentumVal);
    };
    let last = performance.now();
    let raf = 0;
    let uiTick = 0;

    // Precomputed crowd (seeded so it does not flicker).
    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const crowdColors = ['#f8fafc', config.homeClub.accent, config.awayClub.accent, '#fbbf24', '#38bdf8', '#f472b6', '#a3e635'];
    const crowd = Array.from({ length: 1100 }, () => ({
      x: rand(), y: rand(), c: crowdColors[Math.floor(rand() * crowdColors.length)]!,
      ph: rand() * Math.PI * 2,
    }));

    const showBanner = (text: string, secs = 1.8) => { setBanner(text); bannerTimer = secs; };
    sound.unlock();
    if (config.weather === 'RAIN') sound.rain(true);
    sound.whistle(1);
    setScore({ home: homeScore, away: awayScore });
    setSeconds(startSeconds);
    if (isPens) { showBanner('PENALTY SHOOTOUT', 1.8); setMessage('Your kick first — aim ↑↓ with the joystick, hold SHOOT for power.'); }
    else if (config.gameMode === 'LAST MINUTE') { showBanner('89TH MINUTE…', 1.8); setMessage('0–1 down, 60 seconds. Score twice to win!'); }
    else if (config.gameMode === 'SURVIVAL') { showBanner('SURVIVAL — WAVE 1', 1.8); setMessage('Score to add +20s. Concede and lose 10s. How long can you last?'); }
    else showBanner('KICK OFF!', 1.4);

    const nearest = (players: Player[], p: Vec, exclude?: Player) =>
      players.filter((x) => x !== exclude)
        .sort((a, b) => dist(a, p) - dist(b, p))[0];

    const inputVec = (): Vec => {
      let dx = inputRef.current.x;
      let dy = inputRef.current.y;
      const k = keysRef.current;
      if (k.has('a') || k.has('arrowleft')) dx -= 1;
      if (k.has('d') || k.has('arrowright')) dx += 1;
      if (k.has('w') || k.has('arrowup')) dy -= 1;
      if (k.has('s') || k.has('arrowdown')) dy += 1;
      const len = Math.hypot(dx, dy);
      return len > 1 ? { x: dx / len, y: dy / len } : { x: dx, y: dy };
    };

    const resetKickoff = (conceded: Team) => {
      home = makeTeam('HOME', boostedSquad, config.formation);
      away = makeTeam('AWAY', config.awaySquad, FORMATIONS[0]!);
      controlled = 4;
      ball = {
        x: W / 2, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
        owner: conceded === 'HOME' ? home[4]! : away[4]!,
        lastTouch: conceded, shotBy: null, spin: 0, curve: 0, trail: [],
      };
      chargePower = -1;
    };

    const restart = () => {
      homeScore = 0; awayScore = config.gameMode === 'LAST MINUTE' ? 1 : 0; timeLeft = startSeconds;
      finishedGame = false; celebrate = 0; staminaVal = 1;
      beastMeter = 0; beastT = 0; momentumVal = 0; wave = 1; finishedReported = false;
      stats.shots = 0; stats.passes = 0; stats.skills = 0; stats.possHome = 0; stats.possTotal = 0;
      playerStats.clear(); highlights.length = 0; snapshots = []; replay = null;
      pens.round = 0; pens.home = 0; pens.away = 0; pens.phase = 'aim'; pens.sudden = false;
      setBeast(0); setBeastOn(false); setMomentum(0); setRewards(null); setPostStats(null);
      setScore({ home: homeScore, away: awayScore }); setSeconds(startSeconds); setFinished(false);
      resetKickoff('AWAY');
      setMessage('Restarted. Kick-off!');
      showBanner('KICK OFF!', 1.2);
      sound.whistle(1);
    };

    const kickBall = (from: Player, tx: number, ty: number, speed: number, lift = 0) => {
      const dx = tx - ball.x;
      const dy = ty - ball.y;
      const len = Math.hypot(dx, dy) || 1;
      ball.owner = null;
      ball.vx = (dx / len) * speed;
      ball.vy = (dy / len) * speed;
      ball.vz = lift;
      ball.lastTouch = from.team;
      from.kickT = 0.32;
    };

    const pickPassTarget = (from: Player, mates: Player[], through: boolean): Player | undefined => {
      const aim = inputVec();
      const hasAim = Math.hypot(aim.x, aim.y) > 0.25;
      const dir = hasAim ? aim : { x: from.face, y: 0 };
      let best: Player | undefined;
      let bestScore = -Infinity;
      for (const m of mates) {
        if (m === from || m.role === 'GK') continue;
        const dx = m.x - from.x;
        const dy = m.y - from.y;
        const d = Math.hypot(dx, dy) || 1;
        const align = (dx / d) * dir.x + (dy / d) * dir.y;
        const forward = from.team === 'HOME' ? dx : -dx;
        const scoreM = align * 260 - d * 0.22 + (through ? forward * 0.55 : forward * 0.12);
        if (scoreM > bestScore) { bestScore = scoreM; best = m; }
      }
      return best;
    };

    const doPass = (through: boolean) => {
      if (isPens) { if (pens.phase === 'aiAim') pens.dive = -1; return; }
      const me = home[controlled];
      if (!me || finishedGame || celebrate > 0) return;
      if (ball.owner === me) {
        const mate = pickPassTarget(me, home, through);
        if (!mate) return;
        const lead = through ? 120 : 26;
        const tx = clamp(mate.x + (through ? 90 : mate.vx * 0.25), 30, W - 30);
        const ty = clamp(mate.y + mate.vy * 0.25, 30, H - 30);
        const d = Math.hypot(tx - ball.x, ty - ball.y);
        kickBall(me, tx, ty, clamp(d * 2.1 + lead, 340, through ? 640 : 560));
        ball.shotBy = null;
        controlled = home.indexOf(mate);
        stats.passes += 1; pStat(me.char.name).passes += 1;
        if (mate.y < me.y - 40) tendencies.passUp += 1; else if (mate.y > me.y + 40) tendencies.passDown += 1;
        addBeast(0.03); addMomentum(2);
        setMessage(through ? `Through ball to ${mate.char.name}!` : `${mate.char.name} receives.`);
        sound.pass();
      } else if (!through) {
        // Defending: tackle / lunge.
        const owner = ball.owner;
        me.tackleT = 0.38;
        if (owner && owner.team === 'AWAY' && dist(me, owner) < 54 && owner.skillT <= 0) {
          const chance = 0.45 + me.char.tackle / 220;
          if (Math.random() < chance) {
            ball.owner = me; ball.lastTouch = 'HOME'; ball.shotBy = null;
            owner.tackleT = 0.4;
            setMessage(`${me.char.name} wins it back!`);
            pStat(me.char.name).tackles += 1;
            addBeast(0.1); addMomentum(6);
            sound.tackle(); sound.crowdSwell(0.12, 1.2);
          } else {
            me.lungeCd = 0.7;
            setMessage('Tackle missed!');
            sound.tackle();
          }
        } else {
          sound.tackle();
        }
      }
    };

    const doSkill = () => {
      const me = home[controlled];
      if (!me || finishedGame || celebrate > 0 || skillCd > 0 || replay) return;
      if (isPens) { pens.dive = 0; return; } // stay central when saving
      const aim = inputVec();
      const sprinting = inputRef.current.sprint || keysRef.current.has('shift');
      const nearestDef = nearest(away.slice(1), me);
      const defDist = nearestDef ? dist(me, nearestDef) : 999;
      // Contextual skill selection
      let skill = 'STEPOVER';
      if (ball.owner === me && defDist < 46 && nearestDef && Math.abs(nearestDef.y - me.y) < 30 && nearestDef.x > me.x) skill = 'NUTMEG';
      else if (sprinting && ball.owner === me) skill = 'RAINBOW FLICK';
      else if (aim.y < -0.55 || aim.y > 0.55) skill = 'ROULETTE';
      else if (aim.x < -0.55) skill = 'HEEL-TO-HEEL';
      else if (Math.abs(aim.x) > 0.3 && Math.abs(aim.y) > 0.3) skill = 'ELASTICO';
      if ((skillCds[skill] ?? 0) > 0) { setMessage(`${skill} recharging…`); return; }
      const dir = Math.hypot(aim.x, aim.y) > 0.25 ? aim : { x: me.face, y: 0 };
      const perfect = defDist >= 40 && defDist <= 78 && ball.owner === me;
      const burstBase = 300 + me.char.flair * 1.6 + (beastT > 0 ? 70 : 0);
      me.anim = skill; me.animT = 0.5;
      if (skill === 'NUTMEG' && nearestDef) {
        ball.owner = null;
        ball.vx = 430; ball.vy = (nearestDef.y - me.y) * 0.4; ball.shotBy = null;
        me.vx = burstBase * 1.05; me.vy = (me.y < nearestDef.y ? -1 : 1) * 150;
        if (nearestDef) nearestDef.tackleT = 0.6;
      } else if (skill === 'RAINBOW FLICK' && ball.owner === me) {
        ball.owner = null;
        ball.vx = dir.x * 330; ball.vy = dir.y * 200; ball.vz = 330; ball.shotBy = null;
        me.vx = dir.x * burstBase; me.vy = dir.y * burstBase * 0.7;
      } else if (skill === 'ROULETTE') {
        me.vx = dir.x * burstBase * 0.55; me.vy = dir.y * burstBase * 0.95;
      } else if (skill === 'HEEL-TO-HEEL') {
        me.vx = -dir.x * burstBase * 0.4 + burstBase * 0.75; me.vy = (aim.y || 1) * burstBase * 0.55;
      } else {
        me.vx = dir.x * burstBase; me.vy = dir.y * burstBase;
      }
      me.skillT = 0.42;
      skillCd = 1.15;
      skillCds[skill] = skill === 'RAINBOW FLICK' || skill === 'NUTMEG' ? 4.5 : 2.4;
      stats.skills += 1; pStat(me.char.name).skills += 1;
      tendencies.skill += 1;
      if (perfect) {
        addBeast(0.22); addMomentum(9);
        setMessage(`✨ PERFECT TIMING — ${skill}! ${me.char.name} humiliates the defender!`);
        commentate(`Outrageous ${skill.toLowerCase()} from ${me.char.name}!`);
        addHighlight(`${skill} (perfect timing)`);
        sound.perfect();
      } else {
        addBeast(0.09); addMomentum(4);
        setMessage(`${me.char.name} — ${skill}!`);
      }
      sound.skill();
      sound.crowdSwell(0.1, 1.1);
    };

    const doSwitch = () => {
      if (ball.owner && ball.owner.team === 'HOME' && home.indexOf(ball.owner) !== controlled) {
        controlled = home.indexOf(ball.owner);
        return;
      }
      const outfield = home.slice(1);
      const next = nearest(outfield, ball, home[controlled]);
      if (next) {
        controlled = home.indexOf(next);
        setMessage(`Controlling ${next.char.name}.`);
      }
      sound.click();
    };

    const shootDown = () => {
      const me = home[controlled];
      if (!me || finishedGame || celebrate > 0 || replay) return;
      if (isPens) {
        if (pens.phase === 'aim' && chargePower < 0) chargePower = 0;
        else if (pens.phase === 'aiAim') pens.dive = 1; // dive down-screen
        return;
      }
      if (ball.owner === me && chargePower < 0) { chargePower = 0; return; }
      // Contextual special shot on a loose airborne ball
      if (!ball.owner && dist(me, ball) < 52 && ball.z > 16) {
        const kind = ball.z > 52 ? 'BICYCLE KICK' : ball.z > 32 ? 'VOLLEY' : 'HEADER';
        me.anim = kind; me.animT = 0.6; me.kickT = 0.4;
        const targetY = H / 2 + (Math.random() * 2 - 1) * (kind === 'HEADER' ? 52 : 40);
        kickBall(me, W + 30, targetY, kind === 'HEADER' ? 560 : 720, kind === 'BICYCLE KICK' ? 90 : 30);
        ball.shotBy = 'HOME'; ball.curve = 0;
        stats.shots += 1; pStat(me.char.name).shots += 1;
        addBeast(0.14);
        setMessage(`🤸 ${kind} from ${me.char.name}!`);
        commentate(`A ${kind.toLowerCase()}! ${me.char.name} defies gravity!`);
        addHighlight(kind);
        sound.kick(0.85);
        sound.crowdSwell(0.2, 1.8);
      }
    };

    const doFinesse = () => {
      const me = home[controlled];
      if (!me || ball.owner !== me || finishedGame || celebrate > 0 || replay || isPens) return;
      const aim = inputVec();
      const corner = aim.y < -0.2 ? GOAL_TOP + 14 : aim.y > 0.2 ? GOAL_BOTTOM - 14 : (me.y < H / 2 ? GOAL_BOTTOM - 14 : GOAL_TOP + 14);
      // Aim just outside the corner, curl it back in.
      kickBall(me, W + 24, corner + (corner < H / 2 ? -22 : 22), 545 + me.char.shot * 1.1, 95);
      ball.shotBy = 'HOME';
      ball.curve = (corner < H / 2 ? 1 : -1) * 175;
      stats.shots += 1; pStat(me.char.name).shots += 1;
      if (corner < H / 2) tendencies.shotUp += 1; else tendencies.shotDown += 1;
      addBeast(0.07);
      setMessage(`🎯 Finesse curler from ${me.char.name}…`);
      sound.kick(0.45);
      sound.crowdSwell(0.14, 1.5);
    };

    const shootUp = () => {
      const me = home[controlled];
      if (!me || chargePower < 0) return;
      if (isPens) {
        const power = chargePower;
        chargePower = -1; setCharge(0);
        if (pens.phase !== 'aim') return;
        const aim = inputVec();
        const taker = home[4]!;
        const targetY = clamp(H / 2 + aim.y * 62 + (Math.random() * 2 - 1) * (power > 0.9 ? 34 : 12), GOAL_TOP - 30, GOAL_BOTTOM + 30);
        kickBall(taker, W + 26, targetY, 560 + power * 420, power * 130);
        ball.shotBy = 'HOME'; ball.curve = 0;
        pens.phase = 'flight'; pens.timer = 0;
        stats.shots += 1;
        sound.kick(0.4 + power * 0.6);
        return;
      }
      const power = chargePower;
      chargePower = -1;
      setCharge(0);
      if (ball.owner !== me || finishedGame || celebrate > 0) return;
      const aim = inputVec();
      const spread = (1 - me.char.shot / 130) * 46 + (power > 0.92 ? 42 : 0);
      const targetY = clamp(
        H / 2 + aim.y * 58 + (Math.random() * 2 - 1) * spread,
        GOAL_TOP - 26, GOAL_BOTTOM + 26,
      );
      const longRange = me.x < W - 390;
      const speed = (520 + power * 520) * (longRange ? 1.12 : 1) * (beastT > 0 ? 1.14 : 1) * (clutchOn ? 1.05 : 1);
      kickBall(me, W + 30, targetY, speed, power * 190);
      ball.shotBy = 'HOME';
      ball.curve = 0;
      stats.shots += 1; pStat(me.char.name).shots += 1;
      if (targetY < H / 2) tendencies.shotUp += 1; else tendencies.shotDown += 1;
      setMessage(longRange ? `🚀 LONG-RANGE BOMB from ${me.char.name}!` : power > 0.85 ? `${me.char.name} UNLEASHES IT!` : `${me.char.name} shoots!`);
      if (longRange) addHighlight('Long-range attempt');
      sound.kick(0.35 + power * 0.65);
      sound.crowdSwell(0.16, 1.6);
    };

    actionsRef.current = {
      pass: () => doPass(false),
      through: () => doPass(true),
      skill: doSkill,
      switchPlayer: doSwitch,
      shootDown, shootUp, restart, finesse: doFinesse,
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      if (e.repeat) return;
      keysRef.current.add(key);
      if (key === 'x' || key === 'j') doPass(false);
      if (key === 'c' || key === 'k') doPass(true);
      if (key === 'z' || key === 'l') doSkill();
      if (key === 'f') doFinesse();
      if (key === 'q' || key === 'e') doSwitch();
      if (key === ' ') shootDown();
      if (key === 'p' || key === 'escape') setPausedBoth(!pausedRef.current);
      if (key === 'm') onToggleMute();
      if (key === 'r' && (pausedRef.current || finishedGame)) { setPausedBoth(false); restart(); }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysRef.current.delete(key);
      if (key === ' ') shootUp();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const moveToward = (p: Player, target: Vec, speed: number, dt: number) => {
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const len = Math.hypot(dx, dy);
      if (len < 3) { p.vx *= 0.8; p.vy *= 0.8; return; }
      const step = Math.min(len, speed * dt);
      p.x += (dx / len) * step;
      p.y += (dy / len) * step;
      p.vx = (dx / len) * speed;
      p.vy = (dy / len) * speed;
      if (Math.abs(dx) > 6) p.face = dx > 0 ? 1 : -1;
    };

    const finishMatch = (penaltyWin = false) => {
      if (finishedReported) return;
      finishedReported = true;
      finishedGame = true;
      setFinished(true);
      const possession = stats.possTotal > 0 ? Math.round((stats.possHome / stats.possTotal) * 100) : 50;
      const ratings = config.homeSquad.map((c) => {
        const st = playerStats.get(c.name) ?? { goals: 0, shots: 0, passes: 0, tackles: 0, skills: 0 };
        const rating = clamp(6.2 + st.goals * 1.1 + st.shots * 0.12 + st.passes * 0.05 + st.tackles * 0.22 + st.skills * 0.14 + (homeScore > awayScore ? 0.4 : 0), 5.4, 10);
        return { name: c.name, rating };
      }).sort((a, b) => b.rating - a.rating);
      setPostStats({
        shots: stats.shots, passes: stats.passes, skills: stats.skills, possession,
        ratings, mvp: ratings[0]?.name ?? config.homeSquad[0]!.name,
        highlights: [...highlights], wave: config.gameMode === 'SURVIVAL' ? wave : 0,
      });
      setLiveStats({ shots: stats.shots, passes: stats.passes, skills: stats.skills, possession });
      const result: MatchResult = {
        mode: config.gameMode, homeClub: config.homeClub.name, awayClub: config.awayClub.name,
        home: homeScore, away: awayScore, goals: homeScore, skills: stats.skills,
        cleanSheet: awayScore === 0, comeback: trailed, wave: config.gameMode === 'SURVIVAL' ? wave : 0,
        penaltyWin,
      };
      setRewards(onFinish(result));
    };

    const goalScored = (team: Team) => {
      if (team === 'HOME') homeScore += 1; else awayScore += 1;
      if (awayScore > homeScore) trailed = true;
      if (team === 'HOME') {
        const scorer = nearest(home.slice(1), ball) ?? home[4]!;
        pStat(scorer.char.name).goals += 1;
        addHighlight(`GOAL ${scorer.char.name}`);
        commentate(`GOOOAL! ${scorer.char.name} sends the stadium into delirium!`);
        addBeast(0.3); addMomentum(22);
        if (config.gameMode === 'SURVIVAL') {
          timeLeft += 20; wave += 1;
          showBanner(`WAVE ${wave} — +20s`, 1.6);
        }
      } else {
        addMomentum(-20);
        commentate(`${config.awayClub.name} score. The away end erupts.`);
        if (config.gameMode === 'SURVIVAL') timeLeft = Math.max(1, timeLeft - 10);
      }
      // Legendary-goal replay: play back the last seconds in slow motion.
      if (snapshots.length > 18) {
        replay = { frames: snapshots.slice(-42), t: 0 };
      }
      setScore({ home: homeScore, away: awayScore });
      celebrate = 2.1;
      celebrateTeam = team;
      const scorers = team === 'HOME' ? home : away;
      scorers.forEach((p) => { p.celebrateT = 2.1; });
      const club = team === 'HOME' ? config.homeClub : config.awayClub;
      if (config.gameMode !== 'SURVIVAL' || team !== 'HOME') {
        showBanner(config.levelBoost >= 4 && team === 'HOME' ? `👑 LEGENDARY GOAL!` : `GOAL! ${club.name.toUpperCase()}`, 2.1);
      }
      setMessage(team === 'HOME' ? 'GOAL! The crowd goes wild!' : 'Conceded. Shake it off — go again.');
      sound.goal(team === 'HOME');
      sound.whistle(1);
      confetti = Array.from({ length: 130 }, () => ({
        x: Math.random() * VIEW_W, y: 120 + Math.random() * 80,
        vx: (Math.random() - 0.5) * 90, vy: 60 + Math.random() * 130,
        c: config.levelBoost >= 2 && team === 'HOME' ? ['#fbbf24', '#f59e0b', '#fff7cc'][Math.floor(Math.random() * 3)]! : crowdColors[Math.floor(Math.random() * crowdColors.length)]!,
        r: Math.random() * Math.PI,
      }));
    };

    const setupPenalty = (homeKick: boolean) => {
      home = makeTeam('HOME', boostedSquad, config.formation);
      away = makeTeam('AWAY', config.awaySquad, FORMATIONS[0]!);
      const taker = homeKick ? home[4]! : away[4]!;
      const gk = homeKick ? away[0]! : home[0]!;
      taker.x = W - 185; taker.y = H / 2; taker.face = 1;
      gk.x = W - 46; gk.y = H / 2; gk.face = -1;
      controlled = homeKick ? 4 : 0;
      ball = {
        x: W - 168, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
        owner: null, lastTouch: homeKick ? 'HOME' : 'AWAY', shotBy: null, spin: 0, curve: 0, trail: [],
      };
      pens.dive = 0;
    };
    if (isPens) setupPenalty(true);

    const pensDecided = () => {
      const taken = pens.round;
      if (!pens.sudden) {
        const remainingHome = 5 - taken;
        if (pens.home > pens.away + remainingHome) return 'HOME';
        if (pens.away > pens.home + remainingHome - 1 && pens.phase !== 'aim') return 'AWAY';
        if (taken >= 5) {
          if (pens.home !== pens.away) return pens.home > pens.away ? 'HOME' : 'AWAY';
          pens.sudden = true;
          showBanner('SUDDEN DEATH', 1.6);
        }
      } else if (taken > 5 && pens.home !== pens.away) {
        return pens.home > pens.away ? 'HOME' : 'AWAY';
      }
      return null;
    };

    const updatePens = (dt: number) => {
      if (chargePower >= 0) { chargePower = Math.min(1, chargePower + dt * 1.5); setCharge(chargePower); }
      const gkAway = away[0]!;
      const gkHome = home[0]!;
      if (pens.phase === 'aim') {
        gkAway.y = H / 2 + Math.sin(performance.now() / 300) * 26;
        setMessage(`Round ${Math.min(5, pens.round + 1)}${pens.sudden ? ' · SUDDEN DEATH' : ''} — your kick. Aim ↑↓, hold SHOOT. Score: ${pens.home}–${pens.away}`);
        return;
      }
      if (pens.phase === 'aiAim') {
        pens.timer -= dt;
        const aim = inputVec();
        if (aim.y < -0.4) pens.dive = -1;
        else if (aim.y > 0.4) pens.dive = 1;
        setMessage(`Their kick in ${Math.max(0, pens.timer).toFixed(1)}s — PASS dive up · SHOOT dive down · SKILL stay. Score: ${pens.home}–${pens.away}`);
        if (pens.timer <= 0) {
          const taker = away[4]!;
          pens.aiTarget = clamp(H / 2 + (Math.random() * 2 - 1) * 58, GOAL_TOP + 6, GOAL_BOTTOM - 6);
          kickBall(taker, W + 26, pens.aiTarget, 760, 70);
          ball.shotBy = 'AWAY';
          pens.phase = 'aiFlight'; pens.timer = 0;
          sound.kick(0.7);
        }
        return;
      }
      // ball flight (shared physics, simplified)
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      ball.z += ball.vz * dt; ball.vz -= 620 * dt;
      if (ball.z < 0) { ball.z = 0; ball.vz = 0; }
      ball.spin += dt * 9;
      ball.trail.unshift({ x: ball.x, y: ball.y, z: ball.z });
      if (ball.trail.length > 12) ball.trail.pop();
      pens.timer += dt;
      const defendingGK = pens.phase === 'flight' ? gkAway : gkHome;
      // GK dive animation toward chosen/guessed side
      if (pens.phase === 'flight' && pens.timer > 0.12 && defendingGK.diveT <= 0) {
        defendingGK.diveT = 0.6;
        const guess = Math.random() < diff.gkReaction ? Math.sign(ball.y - H / 2) || 1 : (Math.random() < 0.5 ? -1 : 1);
        defendingGK.diveDir = guess;
        defendingGK.y += guess * 34;
      }
      if (pens.phase === 'aiFlight' && pens.timer > 0.1 && defendingGK.diveT <= 0) {
        defendingGK.diveT = 0.6;
        defendingGK.diveDir = pens.dive;
        defendingGK.y += pens.dive * 40;
      }
      const crossed = ball.x > W - 16;
      const inGoal = ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 78;
      const saved = crossed && inGoal && Math.abs(ball.y - defendingGK.y) < 30 && Math.random() < (pens.phase === 'flight' ? diff.gkReaction : 0.92);
      if (crossed || pens.timer > 1.6) {
        const scored = crossed && inGoal && !saved;
        if (pens.phase === 'flight') {
          if (scored) { pens.home += 1; homeScore = pens.home; addBeast(0.2); setMessage('⚽ Buried it!'); sound.goal(true); addHighlight('Penalty scored'); }
          else { setMessage(saved ? '🧤 Saved by their keeper!' : '😱 Missed the target!'); sound.crowdSwell(0.12, 1.4); }
          setScore({ home: pens.home, away: pens.away });
          const winner = pensDecided();
          if (winner) { endPens(winner); return; }
          pens.phase = 'aiAim'; pens.timer = 2.6; pens.dive = 0;
          setupPenalty(false);
        } else {
          if (scored) { pens.away += 1; awayScore = pens.away; setMessage('They score.'); sound.goal(false); }
          else { setMessage(saved ? '🧤 YOU SAVE IT!' : 'They miss!'); addBeast(0.25); sound.save(); addHighlight('Penalty saved'); }
          setScore({ home: pens.home, away: pens.away });
          pens.round += 1;
          const winner = pensDecided();
          if (winner) { endPens(winner); return; }
          pens.phase = 'aim';
          setupPenalty(true);
        }
      }
    };

    const endPens = (winner: Team) => {
      pens.phase = 'done';
      homeScore = pens.home; awayScore = pens.away;
      setScore({ home: homeScore, away: awayScore });
      showBanner(winner === 'HOME' ? '🏆 SHOOTOUT WON' : 'SHOOTOUT LOST', 2.4);
      setMessage(winner === 'HOME' ? 'Nerves of steel — you win the shootout!' : 'Heartbreak from the spot. Run it back.');
      sound.whistle(3);
      finishMatch(winner === 'HOME');
    };

    const update = (dt: number, now: number) => {
      if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) setBanner(null); }
      confetti = confetti.filter((c) => c.y < VIEW_H + 20);
      confetti.forEach((c) => { c.x += c.vx * dt; c.y += c.vy * dt; c.r += dt * 6; });

      [...home, ...away].forEach((p) => {
        p.kickT = Math.max(0, p.kickT - dt);
        p.tackleT = Math.max(0, p.tackleT - dt);
        p.diveT = Math.max(0, p.diveT - dt);
        p.celebrateT = Math.max(0, p.celebrateT - dt);
        p.skillT = Math.max(0, p.skillT - dt);
        p.lungeCd = Math.max(0, p.lungeCd - dt);
        p.animT = Math.max(0, p.animT - dt);
        p.speedNow = Math.hypot(p.vx, p.vy);
        p.runPhase += dt * (4 + p.speedNow * 0.055);
      });

      if (replay) replay.t += dt * 2.0; // slow-motion playback of recorded frames
      if (celebrate > 0) {
        celebrate -= dt;
        ball.vx *= 0.92; ball.vy *= 0.92;
        ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        if (celebrate <= 0 && !finishedGame) {
          replay = null; snapshots = [];
          resetKickoff(celebrateTeam === 'HOME' ? 'AWAY' : 'HOME');
          showBanner('KICK OFF!', 1.0);
          sound.whistle(1);
        }
        return;
      }
      if (finishedGame) return;
      if (isPens) { updatePens(dt); return; }

      timeLeft = Math.max(0, timeLeft - dt);
      setSeconds(Math.ceil(timeLeft));
      if (timeLeft <= 0 && !isPens) {
        setMessage(homeScore > awayScore ? 'Full time — YOU WIN! Egoist supreme.' : homeScore < awayScore ? 'Full time — defeat. Run it back.' : 'Full time — honours even.');
        showBanner('FULL TIME', 2.4);
        sound.whistle(3);
        sound.crowdSwell(0.2, 3);
        finishMatch();
        return;
      }

      // Clutch Mode: late + close
      const clutchNow = !isPens && timeLeft <= 20 && Math.abs(homeScore - awayScore) <= 1;
      if (clutchNow && !clutchOn) {
        clutchOn = true; setClutch(true);
        showBanner('🔥 CLUTCH MODE', 1.5);
        commentate('CLUTCH TIME! One moment decides everything!');
        sound.crowdSwell(0.26, 3);
      } else if (!clutchNow && clutchOn) { clutchOn = false; setClutch(false); }

      // Beast Mode timer
      if (beastT > 0) {
        beastT -= dt;
        beastMeter = clamp(beastT / 12, 0, 1);
        setBeast(beastMeter);
        setBeastOn(beastT > 0);
        if (beastT <= 0) { beastMeter = 0; setBeast(0); }
      }
      for (const k of Object.keys(skillCds)) skillCds[k] = Math.max(0, (skillCds[k] ?? 0) - dt);

      // Possession + snapshot recording + live stats
      if (ball.owner) {
        stats.possTotal += dt;
        if (ball.owner.team === 'HOME') stats.possHome += dt;
      }
      snapTimer += dt;
      if (snapTimer >= 0.1) {
        snapTimer = 0;
        snapshots.push({
          ball: { x: ball.x, y: ball.y, z: ball.z },
          home: home.map((pl) => ({ x: pl.x, y: pl.y, face: pl.face })),
          away: away.map((pl) => ({ x: pl.x, y: pl.y, face: pl.face })),
        });
        if (snapshots.length > 64) snapshots.shift();
        setLiveStats({
          shots: stats.shots, passes: stats.passes, skills: stats.skills,
          possession: stats.possTotal > 0 ? Math.round((stats.possHome / stats.possTotal) * 100) : 50,
        });
      }
      tendencies.play += dt;

      skillCd = Math.max(0, skillCd - dt);
      if (chargePower >= 0) {
        chargePower = Math.min(1, chargePower + dt * 1.5);
        setCharge(chargePower);
      }

      const me = home[controlled]!;
      const aim = inputVec();
      const aimLen = Math.hypot(aim.x, aim.y);
      const sprinting = (inputRef.current.sprint || keysRef.current.has('shift')) && staminaVal > 0.03;
      if (sprinting && aimLen > 0.1) staminaVal = Math.max(0, staminaVal - dt * 0.24);
      else staminaVal = Math.min(1, staminaVal + dt * 0.11);
      uiTick += dt;
      if (uiTick > 0.12) { uiTick = 0; setStamina(staminaVal); }

      // --- controlled player movement (with skill-burst momentum) ---
      if (sprinting && aimLen > 0.1) tendencies.sprint += dt;
      const paceMul = 0.82 + me.char.pace / 320;
      const baseSpeed = (ball.owner === me ? 198 : 218) * paceMul * (beastT > 0 ? 1.16 : 1) * (clutchOn ? 1.05 : 1) * (1 + momentumVal / 900);
      const speed = sprinting ? baseSpeed * 1.42 : baseSpeed;
      if (me.skillT > 0) {
        me.x += me.vx * dt; me.y += me.vy * dt;
        me.vx *= 0.94; me.vy *= 0.94;
      } else if (aimLen > 0.08 && me.lungeCd <= 0) {
        me.vx = aim.x * speed;
        me.vy = aim.y * speed;
        me.x += me.vx * dt;
        me.y += me.vy * dt;
        if (Math.abs(aim.x) > 0.15) me.face = aim.x > 0 ? 1 : -1;
      } else {
        me.vx *= 0.8; me.vy *= 0.8;
      }
      me.x = clamp(me.x, 26, W - 26);
      me.y = clamp(me.y, 26, H - 26);

      // --- home teammates AI ---
      const homeHasBall = ball.owner?.team === 'HOME';
      home.forEach((p, i) => {
        if (i === controlled) return;
        if (ball.owner === p) {
          // Uncontrolled carrier drives forward, then finds you.
          moveToward(p, { x: W - 90, y: H / 2 + Math.sin(now / 620 + i) * 70 }, 168, dt);
          if (p.x > W - 300 && Math.random() < dt * 0.8) {
            kickBall(p, W + 30, H / 2 + (Math.random() * 90 - 45), 600, 60);
            ball.shotBy = 'HOME';
            setMessage(`${p.char.name} shoots!`);
            sound.kick(0.6);
          } else if (Math.random() < dt * 0.35) {
            const mate = nearest(home.slice(1), p, p);
            if (mate) { kickBall(p, mate.x, mate.y, 430); ball.shotBy = null; sound.pass(); }
          }
          return;
        }
        if (p.role === 'GK') {
          const rush = !ball.owner && ball.x < 190 && dist(p, ball) < 150;
          moveToward(p, rush ? ball : { x: 54, y: clamp(ball.y, GOAL_TOP - 6, GOAL_BOTTOM + 6) }, rush ? 215 : 205, dt);
          return;
        }
        const push = homeHasBall ? (p.role === 'FWD' ? 150 : p.role === 'MID' ? 95 : 45) : 0;
        const target = {
          x: clamp(p.home.x + (ball.x - W / 2) * 0.24 + push, 40, W - 60),
          y: clamp(p.home.y + (ball.y - H / 2) * 0.2, 36, H - 36),
        };
        moveToward(p, target, 158, dt);
      });

      // --- away AI ---
      aiPassTimer -= dt;
      const awayPresser = nearest(away.slice(1), ball);
      away.forEach((p, i) => {
        if (ball.owner === p) {
          const weave = Math.sin(now / 430 + i * 2) * 85;
          moveToward(p, { x: 30, y: clamp(H / 2 + weave, 60, H - 60) }, diff.aiSpeed * (0.85 + p.char.pace / 400), dt);
          if (p.x < 300 && Math.random() < dt * 1.1) {
            const err = (Math.random() * 2 - 1) * diff.aiShotError;
            kickBall(p, -30, H / 2 + err, 590, 55);
            ball.shotBy = 'AWAY';
            setMessage(`${p.char.name} shoots for ${config.awayClub.name}!`);
            sound.kick(0.6);
            sound.crowdSwell(0.13, 1.4);
          } else if (aiPassTimer <= 0 && Math.random() < diff.aiPassChance) {
            const mate = nearest(away.slice(1), p, p);
            if (mate && mate.x < p.x + 160) {
              kickBall(p, mate.x, mate.y, 450);
              ball.shotBy = null;
              aiPassTimer = 1.6 + Math.random() * 1.6;
              sound.pass();
            }
          }
          return;
        }
        if (p.role === 'GK') {
          const rush = !ball.owner && ball.x > W - 190 && dist(p, ball) < 150;
          const shotBias = tendencies.shotUp > tendencies.shotDown + 1 ? -16 : tendencies.shotDown > tendencies.shotUp + 1 ? 16 : 0;
          moveToward(p, rush ? ball : { x: W - 54, y: clamp(ball.y + shotBias, GOAL_TOP - 6, GOAL_BOTTOM + 6) }, rush ? 215 : 200 + diff.gkReaction * 40, dt);
          return;
        }
        if (p === awayPresser && ball.owner?.team !== 'AWAY') {
          // Adaptive AI: reads your tendencies and adjusts.
          const sprintHeavy = tendencies.play > 12 && tendencies.sprint / Math.max(1, tendencies.play) > 0.22;
          const skillHeavy = tendencies.skill >= 4;
          const waveBoost = config.gameMode === 'SURVIVAL' ? (wave - 1) * 9 : 0;
          const pressTarget = sprintHeavy && ball.owner
            ? { x: ball.owner.x + 46, y: ball.owner.y } // drop goal-side vs sprinters
            : skillHeavy && ball.owner && dist(p, ball.owner) < 62
              ? { x: p.x, y: p.y } // jockey, don't dive in vs skillers
              : (ball.owner ?? ball);
          moveToward(p, pressTarget, diff.aiSpeed + 12 + waveBoost, dt);
          // AI tackle attempt
          if (ball.owner === me && dist(p, me) < 34 && me.skillT <= 0 && Math.random() < dt * diff.aiTackle * 1.5) {
            p.tackleT = 0.38;
            ball.owner = p; ball.lastTouch = 'AWAY'; ball.shotBy = null;
            setMessage(`${p.char.name} steals it!`);
            sound.tackle();
          }
        } else {
          const drop = ball.owner?.team === 'HOME' ? -55 : 30;
          const passBias = tendencies.passUp > tendencies.passDown + 2 ? -34 : tendencies.passDown > tendencies.passUp + 2 ? 34 : 0;
          moveToward(p, {
            x: clamp(p.home.x + (ball.x - W / 2) * 0.22 + drop, 60, W - 40),
            y: clamp(p.home.y + (ball.y - H / 2) * 0.18 + passBias, 36, H - 36),
          }, diff.aiSpeed * 0.82 + (config.gameMode === 'SURVIVAL' ? (wave - 1) * 7 : 0), dt);
        }
      });

      // --- ball possession / dribbling ---
      if (ball.owner) {
        const o = ball.owner;
        const dirx = o === me && aimLen > 0.1 ? aim.x : o.face;
        const diry = o === me && aimLen > 0.1 ? aim.y : 0;
        const knock = sprinting && o === me ? 30 : 19;
        ball.x = o.x + dirx * knock;
        ball.y = o.y + diry * knock;
        ball.z = 0; ball.vx = o.vx; ball.vy = o.vy; ball.vz = 0;
        ball.trail = [];
      } else {
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z += ball.vz * dt;
        ball.vz -= 620 * dt;
        if (ball.curve !== 0) {
          ball.vy += ball.curve * dt;
          ball.curve *= Math.pow(0.25, dt);
          if (Math.abs(ball.curve) < 4) ball.curve = 0;
        }
        if (ball.z <= 0) {
          ball.z = 0;
          ball.vz = Math.abs(ball.vz) > 90 ? -ball.vz * 0.42 : 0;
          const fr = Math.pow(config.weather === 'RAIN' ? 0.55 : 0.32, dt); // wet pitch = skiddier ball
          ball.vx *= fr; ball.vy *= fr;
        } else {
          const drag = Math.pow(0.82, dt);
          ball.vx *= drag; ball.vy *= drag;
        }
        ball.spin += Math.hypot(ball.vx, ball.vy) * dt * 0.045;
        ball.trail.unshift({ x: ball.x, y: ball.y, z: ball.z });
        if (ball.trail.length > 12) ball.trail.pop();

        const ballSpeed = Math.hypot(ball.vx, ball.vy);

        // Goalposts
        for (const gx of [24, W - 24]) {
          for (const gy of [GOAL_TOP, GOAL_BOTTOM]) {
            if (Math.hypot(ball.x - gx, ball.y - gy) < 13 && ball.z < 80) {
              ball.vx = -ball.vx * 0.55;
              ball.vy += (ball.y < gy ? -1 : 1) * 130;
              ball.x += ball.vx * 0.02;
              setMessage('OFF THE POST!');
              sound.post(); sound.crowdSwell(0.18, 1.8);
            }
          }
        }

        // Goals
        if (ball.x > W - 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 78) { goalScored('HOME'); return; }
        if (ball.x < 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 78) { goalScored('AWAY'); return; }

        // Side boards bounce (cage-style 5v5)
        if (ball.y < 22) { ball.y = 22; ball.vy = Math.abs(ball.vy) * 0.72; }
        if (ball.y > H - 22) { ball.y = H - 22; ball.vy = -Math.abs(ball.vy) * 0.72; }

        // Behind the goal line, outside the posts: goal kick or corner
        if (ball.x > W - 8 || ball.x < 8) {
          const attackingRight = ball.x > W - 8;
          const defendingTeam: Team = attackingRight ? 'AWAY' : 'HOME';
          if (ball.lastTouch !== defendingTeam) {
            const gk = (defendingTeam === 'HOME' ? home : away)[0]!;
            ball.owner = gk; ball.x = gk.x; ball.y = gk.y; ball.z = 0; ball.vx = 0; ball.vy = 0; ball.shotBy = null;
            setMessage(`Goal kick — ${defendingTeam === 'HOME' ? config.homeClub.name : config.awayClub.name} ball.`);
            if (defendingTeam === 'HOME') controlled = 4;
          } else {
            const cornerTeam: Team = attackingRight ? 'HOME' : 'AWAY';
            const taker = nearest((cornerTeam === 'HOME' ? home : away).slice(1), ball)!;
            taker.x = attackingRight ? W - 60 : 60;
            taker.y = ball.y < H / 2 ? 60 : H - 60;
            ball.owner = taker; ball.x = taker.x; ball.y = taker.y; ball.z = 0; ball.vx = 0; ball.vy = 0; ball.shotBy = null;
            if (cornerTeam === 'HOME') controlled = home.indexOf(taker);
            setMessage(`Corner to ${cornerTeam === 'HOME' ? config.homeClub.name : config.awayClub.name}!`);
          }
          sound.whistle(1);
          return;
        }

        // Player interception / blocks / GK saves
        for (const p of [...home, ...away]) {
          const d = dist(p, ball);
          const isGK = p.role === 'GK';
          const reach = isGK ? 34 : 21;
          if (d > reach || ball.z > (isGK ? 74 : 46)) continue;
          if (ball.shotBy && ball.shotBy !== p.team && ballSpeed > 330) {
            if (isGK) {
              const saveChance = diff.gkReaction * (p.team === 'HOME' ? 1.12 : 1) - ballSpeed / 2600;
              p.diveT = 0.55;
              p.diveDir = ball.y >= p.y ? 1 : -1;
              if (Math.random() < saveChance) {
                ball.vx = -ball.vx * 0.34 + (p.team === 'HOME' ? 190 : -190);
                ball.vy = (ball.y - H / 2) * 2.4 + (Math.random() - 0.5) * 160;
                ball.vz = 130;
                ball.shotBy = null;
                ball.lastTouch = p.team;
                setMessage(p.team === 'HOME' ? `${p.char.name} — WHAT A SAVE!` : `${p.char.name} denies you!`);
                if (p.team === 'HOME') { addBeast(0.16); addMomentum(10); addHighlight(`Save by ${p.char.name}`); }
                else addMomentum(-8);
                sound.save();
              } else {
                // Beaten: ball squeezes past the keeper.
                ball.x += ball.vx * 0.045;
              }
            } else if (Math.random() < 0.75) {
              ball.vx = -ball.vx * 0.3 + (Math.random() - 0.5) * 220;
              ball.vy = -ball.vy * 0.3 + (Math.random() - 0.5) * 220;
              ball.shotBy = null;
              ball.lastTouch = p.team;
              setMessage(`Blocked by ${p.char.name}!`);
              sound.tackle();
            }
            break;
          }
          if (ballSpeed < 560) {
            ball.owner = p;
            ball.lastTouch = p.team;
            ball.shotBy = null;
            if (p.team === 'HOME') controlled = home.indexOf(p);
            break;
          }
        }
      }
    };

    // ---------------- drawing ----------------
    const poly = (pts: Vec[], fill: string) => {
      ctx.beginPath();
      pts.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const pitchLine = (pts: Vec[], width = 2, color = 'rgba(255,255,255,.8)') => {
      ctx.beginPath();
      pts.forEach((pt, i) => {
        const s = project(pt.x, pt.y);
        if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    const drawStadium = (now: number) => {
      // Night sky
      const sky = ctx.createLinearGradient(0, 0, 0, 210);
      sky.addColorStop(0, '#050914');
      sky.addColorStop(0.7, '#0b1830');
      sky.addColorStop(1, '#123524');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);

      // Floodlight glow
      for (const fx of [90, VIEW_W / 2, VIEW_W - 90]) {
        const glow = ctx.createRadialGradient(fx, 26, 4, fx, 26, 230);
        glow.addColorStop(0, 'rgba(255,255,230,.5)');
        glow.addColorStop(1, 'rgba(255,255,230,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(fx - 230, 0, 460, 300);
        ctx.fillStyle = '#e8f6ff';
        for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
          ctx.beginPath(); ctx.arc(fx - 21 + c * 14, 18 + r * 13, 4.4, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#1c2733';
        ctx.fillRect(fx - 2, 34, 4, 58);
      }

      // Stands: three tiers of crowd
      const wave = celebrate > 0 ? 3.2 : 1.1;
      for (let tier = 0; tier < 3; tier++) {
        const top = 66 + tier * 34;
        poly([
          { x: 26 - tier * 8, y: top + 30 }, { x: VIEW_W - 26 + tier * 8, y: top + 30 },
          { x: VIEW_W - 52 + tier * 8, y: top }, { x: 52 - tier * 8, y: top },
        ], tier % 2 ? '#101d2e' : '#0c1626');
      }
      for (const fan of crowd) {
        const fx = 44 + fan.x * (VIEW_W - 88);
        const fy = 72 + fan.y * 92 + Math.sin(now / 340 + fan.ph) * wave;
        ctx.fillStyle = fan.c;
        ctx.globalAlpha = 0.55 + fan.y * 0.45;
        ctx.fillRect(fx, fy, 3.4, 4.6);
      }
      ctx.globalAlpha = 1;

      // Stand banner
      ctx.fillStyle = 'rgba(5,10,18,.72)';
      ctx.fillRect(VIEW_W / 2 - 215, 96, 430, 30);
      ctx.fillStyle = '#b8f34b';
      ctx.font = '900 21px "Barlow Condensed", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${config.homeClub.name.toUpperCase()}  vs  ${config.awayClub.name.toUpperCase()}`, VIEW_W / 2, 118);

      // Far ad boards
      const boards = ['STRIKER 5', 'DEVOUR THE PITCH', config.homeClub.name.toUpperCase(), 'EGOIST ENERGY', config.awayClub.name.toUpperCase(), 'SEASON ZERO'];
      const bw = VIEW_W / boards.length;
      boards.forEach((text, i) => {
        ctx.fillStyle = i % 2 ? '#0d1f16' : '#12291b';
        ctx.fillRect(i * bw, 168, bw, 24);
        ctx.strokeStyle = 'rgba(184,243,75,.35)';
        ctx.strokeRect(i * bw + 0.5, 168.5, bw - 1, 23);
        ctx.fillStyle = i % 2 ? '#9fd66a' : '#e7f7d4';
        ctx.font = '800 13px "Barlow Condensed", Impact, sans-serif';
        ctx.fillText(text, i * bw + bw / 2, 184);
      });

      // Pitch with perspective mowing stripes
      for (let i = 0; i < 12; i++) {
        const x0 = (W / 12) * i;
        const x1 = (W / 12) * (i + 1);
        poly([
          project(x0, 0), project(x1, 0), project(x1, H), project(x0, H),
        ], i % 2 ? '#17603c' : '#145434');
      }
      // Vignette depth shading
      const shade = ctx.createLinearGradient(0, 190, 0, VIEW_H);
      shade.addColorStop(0, 'rgba(0,0,0,.34)');
      shade.addColorStop(0.35, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(0,0,0,.22)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 190, VIEW_W, VIEW_H - 190);

      // Pitch markings
      pitchLine([{ x: 24, y: 24 }, { x: W - 24, y: 24 }, { x: W - 24, y: H - 24 }, { x: 24, y: H - 24 }, { x: 24, y: 24 }], 2.4);
      pitchLine([{ x: W / 2, y: 24 }, { x: W / 2, y: H - 24 }]);
      const circle: Vec[] = [];
      for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.22) {
        circle.push({ x: W / 2 + Math.cos(a) * 74, y: H / 2 + Math.sin(a) * 74 });
      }
      pitchLine(circle);
      pitchLine([{ x: 24, y: H / 2 - 122 }, { x: 134, y: H / 2 - 122 }, { x: 134, y: H / 2 + 122 }, { x: 24, y: H / 2 + 122 }]);
      pitchLine([{ x: W - 24, y: H / 2 - 122 }, { x: W - 134, y: H / 2 - 122 }, { x: W - 134, y: H / 2 + 122 }, { x: W - 24, y: H / 2 + 122 }]);
      pitchLine([{ x: 24, y: GOAL_TOP - 34 }, { x: 72, y: GOAL_TOP - 34 }, { x: 72, y: GOAL_BOTTOM + 34 }, { x: 24, y: GOAL_BOTTOM + 34 }]);
      pitchLine([{ x: W - 24, y: GOAL_TOP - 34 }, { x: W - 72, y: GOAL_TOP - 34 }, { x: W - 72, y: GOAL_BOTTOM + 34 }, { x: W - 24, y: GOAL_BOTTOM + 34 }]);

      // 3D goals with nets
      for (const side of [0, 1] as const) {
        const gx = side === 0 ? 24 : W - 24;
        const depth = side === 0 ? -26 : 26;
        const t1 = project(gx, GOAL_TOP);
        const b1 = project(gx, GOAL_BOTTOM);
        const t2 = project(gx + depth, GOAL_TOP);
        const b2 = project(gx + depth, GOAL_BOTTOM);
        const lift = 34 * t1.s;
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 5; i++) {
          const f = i / 5;
          ctx.beginPath();
          ctx.moveTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f - lift);
          ctx.lineTo(t2.x + (b2.x - t2.x) * f, t2.y + (b2.y - t2.y) * f - lift * 0.8);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f);
          ctx.lineTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f - lift);
          ctx.stroke();
        }
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(t1.x, t1.y); ctx.lineTo(t1.x, t1.y - lift);
        ctx.lineTo(b1.x, b1.y - lift); ctx.lineTo(b1.x, b1.y);
        ctx.stroke();
      }

      // Near ad board strip
      ctx.fillStyle = '#0a1710';
      ctx.fillRect(0, VIEW_H - 26, VIEW_W, 26);
      ctx.fillStyle = 'rgba(184,243,75,.85)';
      ctx.font = '800 14px "Barlow Condensed", Impact, sans-serif';
      ctx.fillText('STRIKER 5 · SEASON ZERO · DEVOUR THE PITCH · STRIKER 5 · SEASON ZERO', VIEW_W / 2, VIEW_H - 8);
    };

    const drawPlayer = (p: Player, isControlled: boolean, now: number) => {
      const club = p.team === 'HOME' ? config.homeClub : config.awayClub;
      const pos = project(p.x, p.y);
      const s = pos.s;
      const running = p.speedNow > 26;
      const bob = running ? Math.abs(Math.sin(p.runPhase)) * 3.4 * s : Math.sin(now / 480 + p.runPhase) * 0.8 * s;
      const celebrateJump = p.celebrateT > 0 ? Math.abs(Math.sin(now / 150 + p.runPhase)) * 15 * s : 0;
      const baseY = pos.y;
      const hipY = baseY - 30 * s - bob - celebrateJump;
      const shoulderY = hipY - 25 * s;
      const headR = 9.5 * s;
      const headY = shoulderY - headR - 2 * s;
      const face = p.face;
      const swing = running ? Math.sin(p.runPhase) * 13 * s : 3 * s;
      const diving = p.diveT > 0;
      const tackling = p.tackleT > 0;

      // Shadow
      ctx.beginPath();
      ctx.ellipse(pos.x, baseY + 3 * s, 17 * s, 5.4 * s, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.38)';
      ctx.fill();

      if (isControlled) {
        ctx.beginPath();
        ctx.ellipse(pos.x, baseY + 3 * s, 22 * s, 7.4 * s, 0, 0, Math.PI * 2);
        ctx.strokeStyle = '#b8f34b';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        // direction arrow
        ctx.beginPath();
        ctx.moveTo(pos.x + face * 26 * s, baseY + 2 * s);
        ctx.lineTo(pos.x + face * 36 * s, baseY + 2 * s);
        ctx.lineTo(pos.x + face * 31 * s, baseY - 3.4 * s);
        ctx.closePath();
        ctx.fillStyle = '#b8f34b';
        ctx.fill();
      }
      if (ball.owner === p) {
        ctx.beginPath();
        ctx.ellipse(pos.x, baseY + 3 * s, 19 * s, 6.2 * s, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.65)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (isControlled && beastT > 0) {
        const flicker = 1 + Math.sin(now / 60) * 0.14;
        const aura = ctx.createRadialGradient(pos.x, hipY, 6 * s, pos.x, hipY, 52 * s * flicker);
        aura.addColorStop(0, 'rgba(249,115,22,.5)');
        aura.addColorStop(0.6, 'rgba(239,68,68,.22)');
        aura.addColorStop(1, 'rgba(239,68,68,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(pos.x, hipY, 52 * s * flicker, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(pos.x, hipY);
      if (diving) ctx.rotate(p.diveDir * 1.15);
      else if (p.animT > 0 && p.anim === 'ROULETTE') ctx.rotate((0.5 - p.animT) * Math.PI * 4 * face);
      else if (p.animT > 0 && p.anim === 'BICYCLE KICK') ctx.rotate(-(0.6 - p.animT) * Math.PI * 2.4);
      else if (p.animT > 0 && (p.anim === 'RAINBOW FLICK' || p.anim === 'HEADER' || p.anim === 'VOLLEY')) ctx.translate(0, -Math.sin((0.6 - p.animT) / 0.6 * Math.PI) * 16 * s);
      else if (tackling) ctx.rotate(face * 0.5);
      else if (running) ctx.rotate(face * 0.07);
      ctx.translate(-pos.x, -hipY);

      const leg = (phase: number, kick: boolean) => {
        const footX = pos.x + (kick ? face * 19 * s : Math.sin(phase) * 11 * s + face * 2 * s);
        const footY = kick ? baseY - 13 * s : baseY - Math.max(0, Math.cos(phase)) * (running ? 7 * s : 0);
        const kneeX = pos.x + (footX - pos.x) * 0.45 + face * 3.4 * s;
        const kneeY = (hipY + footY) / 2;
        ctx.strokeStyle = p.char.skin;
        ctx.lineWidth = 5.4 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(pos.x, hipY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(footX, footY);
        ctx.stroke();
        // sock + boot
        ctx.strokeStyle = club.primary;
        ctx.lineWidth = 5.6 * s;
        ctx.beginPath();
        ctx.moveTo(kneeX + (footX - kneeX) * 0.45, kneeY + (footY - kneeY) * 0.45);
        ctx.lineTo(footX, footY);
        ctx.stroke();
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.ellipse(footX + face * 3.4 * s, footY, 5.6 * s, 3 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      };
      leg(p.runPhase, p.kickT > 0);
      leg(p.runPhase + Math.PI, false);

      // Shorts
      ctx.fillStyle = club.secondary;
      ctx.beginPath();
      ctx.moveTo(pos.x - 10 * s, hipY - 7 * s);
      ctx.lineTo(pos.x + 10 * s, hipY - 7 * s);
      ctx.lineTo(pos.x + 8 * s, hipY + 7 * s);
      ctx.lineTo(pos.x - 8 * s, hipY + 7 * s);
      ctx.closePath();
      ctx.fill();

      // Arms
      const armSwing = p.celebrateT > 0 ? -30 * s : swing * 0.75;
      for (const sideSign of [-1, 1]) {
        const shX = pos.x + sideSign * 10.5 * s;
        const handX = shX + (p.celebrateT > 0 ? sideSign * 9 * s : -sideSign * armSwing * 0.55 + face * 2 * s);
        const handY = p.celebrateT > 0 ? shoulderY - 27 * s : hipY - 3 * s + Math.abs(armSwing) * 0.16;
        ctx.strokeStyle = club.primary;
        ctx.lineWidth = 6.4 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(shX, shoulderY + 3 * s);
        ctx.lineTo(shX + (handX - shX) * 0.5, (shoulderY + handY) / 2);
        ctx.stroke();
        ctx.strokeStyle = p.char.skin;
        ctx.lineWidth = 4.8 * s;
        ctx.beginPath();
        ctx.moveTo(shX + (handX - shX) * 0.5, (shoulderY + handY) / 2);
        ctx.lineTo(handX, handY);
        ctx.stroke();
      }

      // Torso kit with stripe + number
      const torsoGrad = ctx.createLinearGradient(pos.x - 12 * s, shoulderY, pos.x + 12 * s, hipY);
      torsoGrad.addColorStop(0, club.primary);
      torsoGrad.addColorStop(1, club.secondary);
      ctx.fillStyle = torsoGrad;
      ctx.beginPath();
      ctx.moveTo(pos.x - 11.5 * s, shoulderY);
      ctx.lineTo(pos.x + 11.5 * s, shoulderY);
      ctx.lineTo(pos.x + 9.5 * s, hipY - 5 * s);
      ctx.lineTo(pos.x - 9.5 * s, hipY - 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.88)';
      ctx.fillRect(pos.x - 2.1 * s, shoulderY, 4.2 * s, hipY - 5 * s - shoulderY);
      ctx.fillStyle = '#0b120c';
      ctx.font = `900 ${10.5 * s}px "Barlow Condensed", Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(String(p.char.number), pos.x, shoulderY + 15 * s);

      // Head + anime hair
      ctx.beginPath();
      ctx.arc(pos.x + face * 1.6 * s, headY, headR, 0, Math.PI * 2);
      ctx.fillStyle = p.char.skin;
      ctx.fill();
      // eyes (determined striker stare)
      ctx.fillStyle = '#14100c';
      ctx.beginPath();
      ctx.arc(pos.x + face * 4.6 * s, headY + 0.6 * s, 1.35 * s, 0, Math.PI * 2);
      ctx.arc(pos.x + face * 0.4 * s, headY + 0.6 * s, 1.35 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14100c';
      ctx.lineWidth = 1.3 * s;
      ctx.beginPath();
      ctx.moveTo(pos.x + face * 2.6 * s, headY - 2.6 * s);
      ctx.lineTo(pos.x + face * 6 * s, headY - 1.7 * s);
      ctx.stroke();

      ctx.fillStyle = p.char.hair;
      const hx = pos.x + face * 1.6 * s;
      const hy = headY - headR * 0.42;
      const style = p.char.hairStyle;
      if (style === 'spiky' || style === 'mohawk') {
        const spikes = style === 'mohawk' ? 5 : 7;
        ctx.beginPath();
        for (let i = 0; i < spikes; i++) {
          const f = i / (spikes - 1);
          const bx = hx - headR + f * headR * 2;
          const tipY = hy - headR * (style === 'mohawk' ? 1.25 : 0.95) * (1 - Math.abs(f - 0.5));
          ctx.moveTo(bx - 3.4 * s, hy + 2.4 * s);
          ctx.lineTo(bx + (face * 3 * s), tipY);
          ctx.lineTo(bx + 3.4 * s, hy + 2.4 * s);
        }
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx, hy + 1.6 * s, headR * 0.96, Math.PI, Math.PI * 2);
        ctx.fill();
      } else if (style === 'long' || style === 'twin') {
        ctx.beginPath();
        ctx.arc(hx, hy + 1.4 * s, headR * 1.02, Math.PI * 0.95, Math.PI * 2.05);
        ctx.fill();
        const strands = style === 'twin' ? [-1, 1] : [-face];
        for (const sd of strands) {
          ctx.beginPath();
          ctx.moveTo(hx + sd * headR * 0.8, hy);
          ctx.quadraticCurveTo(
            hx + sd * headR * 1.5 - face * 4 * s, shoulderY + 8 * s,
            hx + sd * headR * 0.95 - face * 7 * s, hipY - 8 * s,
          );
          ctx.quadraticCurveTo(hx + sd * headR * 0.35, shoulderY + 6 * s, hx + sd * headR * 0.3, hy + 2 * s);
          ctx.closePath();
          ctx.fill();
        }
      } else if (style === 'bun') {
        ctx.beginPath();
        ctx.arc(hx, hy + 1.4 * s, headR * 0.98, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx - face * headR * 0.55, hy - headR * 0.85, headR * 0.44, 0, Math.PI * 2);
        ctx.fill();
      } else if (style === 'curly') {
        for (let i = 0; i < 7; i++) {
          const a = Math.PI + (i / 6) * Math.PI;
          ctx.beginPath();
          ctx.arc(hx + Math.cos(a) * headR * 0.78, hy + 1.6 * s + Math.sin(a) * headR * 0.62, headR * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (style === 'buzz') {
        ctx.beginPath();
        ctx.arc(hx, hy + 2.2 * s, headR * 0.97, Math.PI * 1.02, Math.PI * 1.98);
        ctx.fill();
        ctx.fillStyle = club.accent;
        ctx.fillRect(hx - headR, hy - 0.6 * s, headR * 2, 3 * s);
      } else { // swept
        ctx.beginPath();
        ctx.moveTo(hx - headR, hy + 3.4 * s);
        ctx.quadraticCurveTo(hx - headR * 0.4, hy - headR * 1.25, hx + face * headR * 1.35, hy - headR * 0.55);
        ctx.quadraticCurveTo(hx + face * headR * 0.5, hy + 1.6 * s, hx + headR * 0.8, hy + 3.4 * s);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // Name label for controlled / ball carrier
      if (isControlled || ball.owner === p) {
        ctx.font = `800 ${10.5 * s + 2}px "DM Sans", Arial, sans-serif`;
        ctx.textAlign = 'center';
        const label = p.char.name.toUpperCase();
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(4,10,8,.72)';
        ctx.fillRect(pos.x - tw / 2, headY - headR - 24 * s, tw, 15);
        ctx.fillStyle = isControlled ? '#b8f34b' : '#ffffff';
        ctx.fillText(label, pos.x, headY - headR - 13 * s);
      }
    };

    const drawBall = () => {
      // trail
      ball.trail.forEach((t, i) => {
        const p = project(t.x, t.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y - t.z * p.s * 0.55, (7 - i * 0.45) * p.s, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${0.2 - i * 0.015})`;
        ctx.fill();
      });
      const pos = project(ball.x, ball.y);
      const r = 9.5 * pos.s;
      // shadow shrinks as ball rises
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 3 * pos.s, r * (1 - Math.min(0.55, ball.z / 240)), r * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      ctx.fill();
      const by = pos.y - ball.z * pos.s * 0.55 - r * 0.55;
      const grad = ctx.createRadialGradient(pos.x - r * 0.35, by - r * 0.35, r * 0.2, pos.x, by, r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, '#cbd5e1');
      ctx.beginPath();
      ctx.arc(pos.x, by, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // pentagons rotating with spin
      ctx.fillStyle = '#111827';
      for (let i = 0; i < 5; i++) {
        const a = ball.spin + (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(pos.x + Math.cos(a) * r * 0.58, by + Math.sin(a) * r * 0.58, r * 0.21, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(pos.x, by, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      drawStadium(now);
      if (replay && replay.frames.length > 0) {
        const idx = Math.min(replay.frames.length - 1, Math.floor(replay.t * 10));
        const frame = replay.frames[idx]!;
        const ghosts: Player[] = [
          ...home.map((p, i) => ({ ...p, x: frame.home[i]?.x ?? p.x, y: frame.home[i]?.y ?? p.y, face: frame.home[i]?.face ?? p.face })),
          ...away.map((p, i) => ({ ...p, x: frame.away[i]?.x ?? p.x, y: frame.away[i]?.y ?? p.y, face: frame.away[i]?.face ?? p.face })),
        ].sort((a, b) => a.y - b.y);
        const liveBall = { ...ball };
        ball.x = frame.ball.x; ball.y = frame.ball.y; ball.z = frame.ball.z;
        for (const p of ghosts) drawPlayer(p, false, now);
        drawBall();
        ball.x = liveBall.x; ball.y = liveBall.y; ball.z = liveBall.z;
        ctx.fillStyle = 'rgba(4,10,18,.66)';
        ctx.fillRect(18, 206, 196, 34);
        ctx.fillStyle = '#f87171';
        ctx.beginPath(); ctx.arc(38, 223, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '900 19px "Barlow Condensed", Impact, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('REPLAY · SLOW-MO', 52, 230);
      } else {
        const all = [...home, ...away].sort((a, b) => a.y - b.y);
        for (const p of all) drawPlayer(p, p.team === 'HOME' && home.indexOf(p) === controlled, now);
        drawBall();
      }

      // Weather overlays
      if (config.weather === 'RAIN') {
        ctx.strokeStyle = 'rgba(186,225,255,.4)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (const d of rainDrops) {
          d.y += d.v * 0.016; d.x -= 130 * 0.016;
          if (d.y > VIEW_H) { d.y = -12; d.x = Math.random() * (VIEW_W + 120); }
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - 3.4, d.y + 13);
        }
        ctx.stroke();
        ctx.fillStyle = 'rgba(30,60,90,.13)';
        ctx.fillRect(0, 190, VIEW_W, VIEW_H - 190);
      } else if (config.weather === 'FOG') {
        for (let i = 0; i < 5; i++) {
          const fx = ((now / 90 + i * 260) % (VIEW_W + 420)) - 210;
          const fog = ctx.createRadialGradient(fx, 330 + (i % 3) * 90, 20, fx, 330 + (i % 3) * 90, 280);
          fog.addColorStop(0, 'rgba(226,238,240,.34)');
          fog.addColorStop(1, 'rgba(226,238,240,0)');
          ctx.fillStyle = fog;
          ctx.fillRect(0, 170, VIEW_W, VIEW_H - 170);
        }
        const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 190, VIEW_W / 2, VIEW_H / 2, 640);
        vig.addColorStop(0, 'rgba(210,225,228,0)');
        vig.addColorStop(1, 'rgba(210,225,228,.42)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }

      // Charge-shot arrow
      if (chargePower >= 0) {
        const me = home[controlled]!;
        const pos = project(me.x, me.y);
        const len = 44 + chargePower * 95;
        ctx.strokeStyle = chargePower > 0.92 ? '#f87171' : '#b8f34b';
        ctx.lineWidth = 4;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(pos.x + 14, pos.y - 18 * pos.s);
        ctx.lineTo(pos.x + 14 + len, pos.y - 18 * pos.s);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Confetti
      for (const c of confetti) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.r);
        ctx.fillStyle = c.c;
        ctx.fillRect(-3.4, -2, 6.8, 4);
        ctx.restore();
      }
    };

    const tick = (nowMs: number) => {
      const dt = Math.min(0.033, (nowMs - last) / 1000);
      last = nowMs;
      if (!pausedRef.current) update(dt, nowMs);
      draw(nowMs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      actionsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  // ---- analogue joystick (pointer events, works mouse + touch) ----
  const joyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointer.current !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    let dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    let dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    const dead = 0.14;
    inputRef.current.x = Math.abs(dx) < dead ? 0 : dx;
    inputRef.current.y = Math.abs(dy) < dead ? 0 : dy;
    setJoyKnob({ x: dx, y: dy, active: true });
  };
  const joyEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointer.current !== e.pointerId) return;
    joyPointer.current = null;
    inputRef.current.x = 0;
    inputRef.current.y = 0;
    setJoyKnob({ x: 0, y: 0, active: false });
  };

  const holdBtn = (down: () => void, up?: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      sound.unlock();
      down();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => { e.preventDefault(); up?.(); },
    onPointerLeave: () => up?.(),
    onPointerCancel: () => up?.(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const result = score.home > score.away ? 'VICTORY' : score.home < score.away ? 'DEFEAT' : 'DRAW';

  return (
    <section className="game-shell" aria-label="Striker 5 match">
      <div className="game-head">
        <div>
          <small>{config.gameMode} · {config.difficulty} · {config.weather} · {config.archetype}</small>
          <h2>
            <span style={{ color: config.homeClub.accent }}>{config.homeClub.name.toUpperCase()}</span>
            {' '}<span>{score.home}–{score.away}</span>{' '}
            <span style={{ color: config.awayClub.accent }}>{config.awayClub.name.toUpperCase()}</span>
          </h2>
        </div>
        <div className={`game-clock${clutch ? ' clock-clutch' : ''}`} aria-label="Match clock">{clock}{clutch ? ' 🔥' : ''}</div>
        <div className="game-head-btns">
          <button type="button" className="icon-action" onClick={() => { sound.unlock(); onToggleMute(); }}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}>{muted ? '🔇' : '🔊'}</button>
          <button type="button" className="icon-action" onClick={() => setPausedBoth(!paused)}
            aria-label={paused ? 'Resume' : 'Pause'}>{paused ? '▶' : '⏸'}</button>
          <button type="button" className="ghost-btn" onClick={onExit}>EXIT MATCH</button>
        </div>
      </div>

      <div className="pitch-wrap">
        <canvas ref={canvasRef} className="game-canvas" width={VIEW_W} height={VIEW_H}
          aria-label="5v5 football match in a floodlit stadium" />
        {banner && <div className="match-banner" key={banner + String(score.home) + String(score.away)}>{banner}</div>}

        {/* touch / mouse controls overlay */}
        <div
          className={`joystick${joyKnob.active ? ' joy-active' : ''}`}
          role="application"
          aria-label="Analogue joystick"
          onPointerDown={(e) => {
            e.preventDefault();
            sound.unlock();
            joyPointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            joyMove(e);
          }}
          onPointerMove={joyMove}
          onPointerUp={joyEnd}
          onPointerCancel={joyEnd}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="joy-knob" style={{
            transform: `translate(calc(-50% + ${joyKnob.x * 34}px), calc(-50% + ${joyKnob.y * 34}px))`,
          }} />
        </div>

        <div className="touch-actions">
          <button type="button" className="touch-btn btn-switch" {...holdBtn(() => actionsRef.current?.switchPlayer())}>SWITCH</button>
          <button type="button" className="touch-btn btn-skill" {...holdBtn(() => actionsRef.current?.skill())}>SKILL</button>
          <button type="button" className="touch-btn btn-through" {...holdBtn(() => actionsRef.current?.through())}>THROUGH</button>
          <button type="button" className="touch-btn btn-sprint"
            {...holdBtn(() => { inputRef.current.sprint = true; }, () => { inputRef.current.sprint = false; })}>SPRINT</button>
          <button type="button" className="touch-btn btn-pass" {...holdBtn(() => actionsRef.current?.pass())}>PASS / TACKLE</button>
          <button type="button" className="touch-btn btn-finesse" {...holdBtn(() => actionsRef.current?.finesse())}>FINESSE</button>
          <button type="button" className="touch-btn btn-shoot"
            {...holdBtn(() => actionsRef.current?.shootDown(), () => actionsRef.current?.shootUp())}>SHOOT</button>
        </div>

        {(paused || finished) && (
          <div className="match-overlay">
            <h3>{finished ? result : 'PAUSED'}</h3>
            <p>
              {config.homeClub.name} {score.home}–{score.away} {config.awayClub.name}
              {finished ? (result === 'VICTORY' ? ' · Egoist supreme. 🏆' : result === 'DRAW' ? ' · Honours even.' : ' · The pitch demands a rematch.') : ''}
            </p>
            {finished && postStats && (
              <div className="post-stats">
                <span>⭐ MVP: <b>{postStats.mvp}</b></span>
                <span>Shots {postStats.shots} · Passes {postStats.passes} · Skills {postStats.skills} · Possession {postStats.possession}%{postStats.wave ? ` · Wave ${postStats.wave}` : ''}</span>
                <span>{postStats.ratings.map((r) => `${r.name} ${r.rating.toFixed(1)}`).join(' · ')}</span>
                {postStats.highlights.length > 0 && <span>🎬 {postStats.highlights.slice(-4).join(' | ')}</span>}
                {rewards && <span className="rewards-line">+{rewards.xpEarned} XP{rewards.dailyDone ? ' · Daily challenge complete ✅' : ''}{rewards.newAchievements.length ? ` · 🏅 ${rewards.newAchievements.map((a) => ACHIEVEMENTS[a] ?? a).join('; ')}` : ''}</span>}
              </div>
            )}
            <div className="overlay-btns">
              {!finished && <button type="button" className="primary-btn" onClick={() => setPausedBoth(false)}>RESUME</button>}
              <button type="button" className="primary-btn"
                onClick={() => { setPausedBoth(false); setFinished(false); if (finished) onRematch(); else actionsRef.current?.restart(); }}>
                {finished ? 'REMATCH' : 'RESTART'}
              </button>
              {finished && nextLabel && <button type="button" className="primary-btn" onClick={onNextMatch}>{nextLabel}</button>}
              <button type="button" className="ghost-btn overlay-ghost" onClick={onChangeTeams}>CHANGE TEAMS</button>
              <button type="button" className="ghost-btn overlay-ghost" onClick={onExit}>EXIT</button>
            </div>
          </div>
        )}
      </div>

      <div className="game-hud">
        <p className="game-message" role="status">{message}</p>
        <div className="hud-bars">
          <label>{beastOn ? '🔥 BEAST MODE' : 'BEAST METER'}
            <span className="hud-track"><i className="hud-fill hud-beast" style={{ width: `${beast * 100}%` }} /></span>
          </label>
          <label>MOMENTUM
            <span className="hud-track hud-momentum"><i className="hud-fill" style={{
              width: `${Math.abs(momentum)}%`,
              marginLeft: momentum >= 0 ? '50%' : `${50 - Math.abs(momentum)}%`,
              background: momentum >= 0 ? '#b8f34b' : '#f87171',
            }} /></span>
          </label>
        </div>
        <div className="hud-bars">
          <label>SHOT POWER
            <span className="hud-track"><i className={charge > 0.92 ? 'hud-fill hud-hot' : 'hud-fill'} style={{ width: `${charge * 100}%` }} /></span>
          </label>
          <label>STAMINA
            <span className="hud-track"><i className="hud-fill hud-stamina" style={{ width: `${stamina * 100}%` }} /></span>
          </label>
        </div>
      </div>
      <p className="commentary" role="status">{commentary}</p>
      <p className="live-stats">
        Shots {liveStats.shots} · Passes {liveStats.passes} · Skills {liveStats.skills} · Possession {liveStats.possession}%
        {config.gameMode === 'SURVIVAL' ? ' · Goals add +20s, conceding −10s' : ''}
        {config.gameMode === 'PENALTIES' ? ' · Aim with joystick ↑↓, SHOOT to strike; when saving: PASS dive up, SHOOT dive down, SKILL stay' : ''}
      </p>
      <p className="controls-hint">
        WASD / arrows / joystick move · SHIFT sprint · X pass/tackle · C through ball · Z skill burst ·
        hold SPACE to charge shot · F finesse · Q switch · P pause · M mute
      </p>
    </section>
  );
}

// ============================ ROOT ============================

export default function GameCanvas({ mode, onExit }: { mode: string; onExit: () => void }) {
  const soundRef = useRef<SoundEngine | null>(null);
  if (!soundRef.current) soundRef.current = new SoundEngine();
  const sound = soundRef.current;
  const [config, setConfig] = useState<MatchConfig | null>(null);
  const [matchKey, setMatchKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [nextLabel, setNextLabel] = useState<string | null>(null);

  const toggleMute = () => {
    setMuted((m) => {
      sound.setMuted(!m);
      return !m;
    });
  };

  const handleFinish = (result: MatchResult): Rewards => {
    const outcome = applyResult(progress, result);
    setProgress(outcome.progress);
    if (config?.gameMode === 'TOURNAMENT') {
      const round = outcome.progress.tournament.round;
      setNextLabel(result.home > result.away
        ? (round === 0 ? '🏆 NEW TOURNAMENT' : `NEXT: ${['QUARTER-FINAL', 'SEMI-FINAL', 'FINAL'][round]}`)
        : 'RETRY TOURNAMENT');
    } else if (config?.gameMode === 'CAREER') {
      setNextLabel(`NEXT FIXTURE ${outcome.progress.career.fixture + 1}/5`);
    } else {
      setNextLabel(null);
    }
    return { xpEarned: outcome.xpEarned, newAchievements: outcome.newAchievements, dailyDone: outcome.dailyDone };
  };

  const handleNextMatch = () => {
    if (!config) return;
    const others = CLUBS.filter((c) => c.id !== config.homeClub.id);
    const idx = config.gameMode === 'CAREER'
      ? progress.career.fixture % others.length
      : (progress.tournament.round + progress.matches) % others.length;
    const nextOpponent = others[idx] ?? others[0]!;
    setConfig({ ...config, awayClub: nextOpponent });
    setNextLabel(null);
    setMatchKey((k) => k + 1);
  };

  if (!config) {
    return (
      <SetupScreen
        mode={mode}
        sound={sound}
        progress={progress}
        onExit={onExit}
        onStart={(cfg) => { setConfig(cfg); setNextLabel(null); setMatchKey((k) => k + 1); }}
      />
    );
  }
  return (
    <Match
      key={matchKey}
      config={config}
      sound={sound}
      muted={muted}
      onToggleMute={toggleMute}
      onExit={onExit}
      onChangeTeams={() => setConfig(null)}
      onRematch={() => { setNextLabel(null); setMatchKey((k) => k + 1); }}
      onFinish={handleFinish}
      onNextMatch={handleNextMatch}
      nextLabel={nextLabel}
    />
  );
}
