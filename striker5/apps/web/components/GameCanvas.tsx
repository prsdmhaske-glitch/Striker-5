'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ARCHETYPES, CLUBS, DIFFICULTY_SETTINGS, FORMATIONS, type MatchConfig,
} from './matchData';
import {
  ACHIEVEMENTS, applyResult, loadProgress, type MatchResult, type Progress,
} from './progression';
import { SoundEngine } from './sound';
import {
  GOAL_BOTTOM, GOAL_TOP, H, MATCH_SECONDS, VIEW_H, VIEW_W, W,
  clamp, dist, makeTeam, project,
  type Ball, type Player, type Team, type Vec,
} from './gameCore';
import { SetupScreen } from './SetupScreen';
import { drawBall, drawPlayer, drawStadium } from './render';

// ---------------------------------------------------------------------------
// Striker 5 match engine: canvas 2.5D stadium, animated original anime-style
// striker characters, analogue controls and generated WebAudio sound.
// ---------------------------------------------------------------------------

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

function Match({ config, sound, muted, onToggleMute, onExit, onFullscreen, onChangeTeams, onRematch, onFinish, onNextMatch, nextLabel }: {
  config: MatchConfig;
  sound: SoundEngine;
  muted: boolean;
  onToggleMute: () => void;
  onExit: () => void;
  onFullscreen: () => void;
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
    // Cap backing-store resolution: sharp on retina, never wasteful.
    let renderScale = 1;
    let staticLayer: HTMLCanvasElement | null = null;
    let crowdLayers: HTMLCanvasElement[] | null = null;
    const fitCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(320, rect.width || VIEW_W);
      const target = Math.min(window.devicePixelRatio || 1, 1.75, 1920 / cssW);
      const next = clamp(target, 0.75, 2);
      const w = Math.round(VIEW_W * next);
      const h = Math.round(VIEW_H * next);
      if (canvas.width === w && canvas.height === h) return;
      renderScale = next;
      canvas.width = w;
      canvas.height = h;
      ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
      staticLayer = null; // rebuild cached layers at the new scale
      crowdLayers = null;
    };
    fitCanvas();
    const resizeObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitCanvas) : null;
    resizeObs?.observe(canvas);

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
      owner: home[4] ?? null, lastTouch: 'HOME', shotBy: null, spin: 0, curve: 0, trail: [], rx: W / 2, ry: H / 2, rz: 0,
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
    let lastSecondShown = -1;
    let pensMsgTimer = 0;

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

    const nearest = (players: Player[], p: Vec, exclude?: Player) => {
      let best: Player | undefined;
      let bestD = Infinity;
      for (const x of players) {
        if (x === exclude) continue;
        const d = (x.x - p.x) * (x.x - p.x) + (x.y - p.y) * (x.y - p.y);
        if (d < bestD) { bestD = d; best = x; }
      }
      return best;
    };

    const inputState: Vec = { x: 0, y: 0 }; // reused, no per-frame allocation
    const inputVec = (): Vec => {
      let dx = inputRef.current.x;
      let dy = inputRef.current.y;
      const k = keysRef.current;
      if (k.has('a') || k.has('arrowleft')) dx -= 1;
      if (k.has('d') || k.has('arrowright')) dx += 1;
      if (k.has('w') || k.has('arrowup')) dy -= 1;
      if (k.has('s') || k.has('arrowdown')) dy += 1;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      inputState.x = dx; inputState.y = dy;
      return inputState;
    };

    // Steering: accelerate toward a desired velocity with a turn-rate limit,
    // so players plant, turn and stop naturally instead of snapping/sliding.
    const steer = (p: Player, desVx: number, desVy: number, accel: number, dt: number) => {
      const dvx = desVx - p.vx;
      const dvy = desVy - p.vy;
      const dv = Math.hypot(dvx, dvy);
      const maxDelta = accel * dt;
      if (dv <= maxDelta || dv === 0) { p.vx = desVx; p.vy = desVy; }
      else { p.vx += (dvx / dv) * maxDelta; p.vy += (dvy / dv) * maxDelta; }
    };

    // Integrate every player once per step + soft body separation/collisions.
    const integratePlayers = (dt: number) => {
      for (const team of [home, away]) {
        for (const p of team) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < 24) { p.x = 24; if (p.vx < 0) p.vx = 0; }
          if (p.x > W - 24) { p.x = W - 24; if (p.vx > 0) p.vx = 0; }
          if (p.y < 24) { p.y = 24; if (p.vy < 0) p.vy = 0; }
          if (p.y > H - 24) { p.y = H - 24; if (p.vy > 0) p.vy = 0; }
          if (Math.abs(p.vx) > 28) p.face = p.vx > 0 ? 1 : -1;
        }
      }
      for (let i = 0; i < 10; i++) {
        for (let j = i + 1; j < 10; j++) {
          const a = (i < 5 ? home[i] : away[i - 5])!;
          const b = (j < 5 ? home[j] : away[j - 5])!;
          const dx = b.x - a.x; const dy = b.y - a.y;
          const minD = a.role === 'GK' || b.role === 'GK' ? 34 : 30;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD || d2 === 0) continue;
          const d = Math.sqrt(d2);
          const push = ((minD - d) / d) * 0.5;
          a.x -= dx * push; a.y -= dy * push;
          b.x += dx * push; b.y += dy * push;
          // Damp the closing velocity along the contact normal (body check).
          const nx = dx / d; const ny = dy / d;
          const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (closing > 0) {
            const impulse = closing * 0.42;
            a.vx -= nx * impulse; a.vy -= ny * impulse;
            b.vx += nx * impulse; b.vy += ny * impulse;
          }
        }
      }
    };

    const resetKickoff = (conceded: Team) => {
      home = makeTeam('HOME', boostedSquad, config.formation);
      away = makeTeam('AWAY', config.awaySquad, FORMATIONS[0]!);
      controlled = 4;
      ball = {
        x: W / 2, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
        owner: conceded === 'HOME' ? home[4]! : away[4]!,
        lastTouch: conceded, shotBy: null, spin: 0, curve: 0, trail: [], rx: W / 2, ry: H / 2, rz: 0,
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
      ball.vx = (dx / len) * speed + from.vx * 0.32;
      ball.vy = (dy / len) * speed + from.vy * 0.32;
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
        const travel = clamp(dist(me, mate) / 520, 0.15, 0.85);
        const tx = clamp(mate.x + mate.vx * travel + (through ? 95 : 0), 30, W - 30);
        const ty = clamp(mate.y + mate.vy * travel, 30, H - 30);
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
        if (owner && owner.team === 'AWAY') {
          // Lunge toward the carrier; reach + closing speed decide it.
          const dx = owner.x - me.x; const dy = owner.y - me.y;
          const d = Math.hypot(dx, dy) || 1;
          me.vx += (dx / d) * 210; me.vy += (dy / d) * 210;
        }
        if (owner && owner.team === 'AWAY' && dist(me, owner) < 56 && owner.skillT <= 0) {
          const closing = Math.hypot(me.vx - owner.vx, me.vy - owner.vy);
          const chance = clamp(0.34 + me.char.tackle / 260 + closing / 1400, 0.15, 0.92);
          if (Math.random() < chance) {
            if (Math.random() < 0.3) {
              // Ball spills loose instead of sticking to the tackler.
              ball.owner = null;
              ball.vx = me.vx * 0.7 + (Math.random() - 0.5) * 160;
              ball.vy = me.vy * 0.7 + (Math.random() - 0.5) * 160;
            } else {
              ball.owner = me;
            }
            ball.lastTouch = 'HOME'; ball.shotBy = null;
            owner.tackleT = 0.4; owner.vx *= 0.45; owner.vy *= 0.45;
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
      const spread = (1 - me.char.shot / 130) * 46 + (power > 0.92 ? 42 : 0) + Math.hypot(me.vx, me.vy) * 0.055;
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
      // Arrive behaviour: ease off near the target instead of orbiting it.
      const desired = len < 4 ? 0 : speed * clamp(len / 64, 0.18, 1);
      const accel = 620 + p.char.pace * 5.2; // ~980-1120 px/s^2
      steer(p, len > 0 ? (dx / len) * desired : 0, len > 0 ? (dy / len) * desired : 0, accel, dt);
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
      for (const team of [home, away]) for (const pl of team) { pl.px = pl.x; pl.py = pl.y; pl.rx = pl.x; pl.ry = pl.y; pl.vx = 0; pl.vy = 0; }
      controlled = homeKick ? 4 : 0;
      ball = {
        x: W - 168, y: H / 2, z: 0, vx: 0, vy: 0, vz: 0,
        owner: null, lastTouch: homeKick ? 'HOME' : 'AWAY', shotBy: null, spin: 0, curve: 0, trail: [], rx: W - 168, ry: H / 2, rz: 0,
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
        steer(gkAway, 0, (H / 2 + Math.sin(performance.now() / 300) * 26 - gkAway.y) * 6, 900, dt);
        integratePlayers(dt);
        pensMsgTimer -= dt;
        if (pensMsgTimer <= 0) {
          pensMsgTimer = 0.25;
          setMessage(`Round ${Math.min(5, pens.round + 1)}${pens.sudden ? ' · SUDDEN DEATH' : ''} — your kick. Aim ↑↓, hold SHOOT. Score: ${pens.home}–${pens.away}`);
        }
        return;
      }
      if (pens.phase === 'aiAim') {
        pens.timer -= dt;
        const aim = inputVec();
        if (aim.y < -0.4) pens.dive = -1;
        else if (aim.y > 0.4) pens.dive = 1;
        steer(gkHome, 0, aim.y * 190, 1000, dt);
        integratePlayers(dt);
        pensMsgTimer -= dt;
        if (pensMsgTimer <= 0) {
          pensMsgTimer = 0.2;
          setMessage(`Their kick in ${Math.max(0, pens.timer).toFixed(1)}s — PASS dive up · SHOOT dive down · SKILL stay. Score: ${pens.home}–${pens.away}`);
        }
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
        defendingGK.vy += guess * 380;
      }
      if (pens.phase === 'aiFlight' && pens.timer > 0.1 && defendingGK.diveT <= 0) {
        defendingGK.diveT = 0.6;
        defendingGK.diveDir = pens.dive;
        defendingGK.vy += pens.dive * 420;
      }
      integratePlayers(dt); // keeper dive travels, everyone else settles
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

      for (const team of [home, away]) for (const p of team) {
        p.kickT = Math.max(0, p.kickT - dt);
        p.tackleT = Math.max(0, p.tackleT - dt);
        p.diveT = Math.max(0, p.diveT - dt);
        p.celebrateT = Math.max(0, p.celebrateT - dt);
        p.skillT = Math.max(0, p.skillT - dt);
        p.lungeCd = Math.max(0, p.lungeCd - dt);
        p.animT = Math.max(0, p.animT - dt);
        p.speedNow = Math.hypot(p.vx, p.vy);
        p.runPhase += dt * (4 + p.speedNow * 0.055);
      }

      if (replay) replay.t += dt * 2.0; // slow-motion playback of recorded frames
      if (celebrate > 0) {
        celebrate -= dt;
        for (const team of [home, away]) for (const p of team) steer(p, 0, 0, 700, dt);
        integratePlayers(dt);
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
      if (finishedGame) {
        for (const team of [home, away]) for (const p of team) steer(p, 0, 0, 800, dt);
        integratePlayers(dt);
        return;
      }
      if (isPens) { updatePens(dt); return; }

      timeLeft = Math.max(0, timeLeft - dt);
      const secNow = Math.ceil(timeLeft);
      if (secNow !== lastSecondShown) { lastSecondShown = secNow; setSeconds(secNow); }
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
      if (chargePower >= 0) chargePower = Math.min(1, chargePower + dt * 1.5);

      const me = home[controlled]!;
      const aim = inputVec();
      const aimLen = Math.hypot(aim.x, aim.y);
      const sprinting = (inputRef.current.sprint || keysRef.current.has('shift')) && staminaVal > 0.03;
      if (sprinting && aimLen > 0.1) staminaVal = Math.max(0, staminaVal - dt * 0.24);
      else staminaVal = Math.min(1, staminaVal + dt * 0.11);
      uiTick += dt;
      if (uiTick > 0.05) {
        uiTick = 0;
        setStamina(staminaVal);
        setCharge(chargePower >= 0 ? chargePower : 0);
        if (beastT > 0) setBeast(beastMeter);
      }

      // --- controlled player movement (with skill-burst momentum) ---
      if (sprinting && aimLen > 0.1) tendencies.sprint += dt;
      const paceMul = 0.82 + me.char.pace / 320;
      const baseSpeed = (ball.owner === me ? 198 : 218) * paceMul * (beastT > 0 ? 1.16 : 1) * (clutchOn ? 1.05 : 1) * (1 + momentumVal / 900);
      const speed = sprinting ? baseSpeed * 1.42 : baseSpeed;
      if (me.skillT > 0) {
        // Skill burst keeps its momentum, bleeding off through drag.
        const drag = Math.pow(0.16, dt);
        me.vx *= drag; me.vy *= drag;
        if (aimLen > 0.08) steer(me, aim.x * speed, aim.y * speed, 420, dt);
      } else if (aimLen > 0.08 && me.lungeCd <= 0) {
        // Analogue magnitude = target speed; reversing direction costs time
        // (turn rate), sprinting wide turns are heavier than close control.
        const curSpeed = Math.hypot(me.vx, me.vy);
        const align = curSpeed > 30 ? (me.vx * aim.x + me.vy * aim.y) / curSpeed : 1;
        const turnFactor = clamp(0.45 + align * 0.55, 0.3, 1);
        const accel = (ball.owner === me ? 980 : 1180) * turnFactor * (sprinting ? 0.82 : 1);
        steer(me, aim.x * speed, aim.y * speed, accel, dt);
      } else {
        // Plant and stop: strong but finite deceleration, no ice-skating.
        steer(me, 0, 0, me.lungeCd > 0 ? 620 : 1500, dt);
      }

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
          if (ball.owner === me && dist(p, me) < 40 && me.skillT <= 0 && Math.random() < dt * diff.aiTackle * 1.5) {
            p.tackleT = 0.38;
            const dx = me.x - p.x; const dy = me.y - p.y;
            const d = Math.hypot(dx, dy) || 1;
            p.vx += (dx / d) * 190; p.vy += (dy / d) * 190;
            if (Math.random() < 0.35) {
              ball.owner = null;
              ball.vx = p.vx * 0.65 + (Math.random() - 0.5) * 150;
              ball.vy = p.vy * 0.65 + (Math.random() - 0.5) * 150;
            } else {
              ball.owner = p;
            }
            ball.lastTouch = 'AWAY'; ball.shotBy = null;
            me.vx *= 0.5; me.vy *= 0.5;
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

      integratePlayers(dt);

      // --- ball possession / dribbling ---
      if (ball.owner) {
        const o = ball.owner;
        const oSpeed = Math.hypot(o.vx, o.vy);
        // Touch direction: input for you, velocity/heading for AI carriers.
        let dirx: number = o.face; let diry = 0;
        if (o === me && aimLen > 0.1) { dirx = aim.x; diry = aim.y; }
        else if (oSpeed > 24) { dirx = o.vx / oSpeed; diry = o.vy / oSpeed; }
        // Sprinting knocks it further ahead (heavier touch, easier to steal);
        // close control keeps it tight. Ball chases the touch point with
        // spring physics so turns and stops look natural.
        const knock = o === me && sprinting ? 34 : oSpeed > 230 ? 27 : 20;
        const tx = o.x + dirx * knock;
        const ty = o.y + diry * knock;
        const spring = o.skillT > 0 ? 16 : 11;
        ball.vx += ((tx - ball.x) * spring + o.vx - ball.vx) * Math.min(1, dt * 14);
        ball.vy += ((ty - ball.y) * spring + o.vy - ball.vy) * Math.min(1, dt * 14);
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z = 0; ball.vz = 0;
        ball.spin += oSpeed * dt * 0.04;
        if (ball.trail.length) ball.trail.length = 0;
        // Heavy touch at full sprint can run away from you.
        if (dist(o, ball) > 58 && o.skillT <= 0) {
          ball.owner = null; ball.shotBy = null;
          setMessage('Heavy touch — ball runs loose!');
        }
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
          const impact = Math.abs(ball.vz);
          ball.z = 0;
          ball.vz = impact > 90 ? impact * 0.44 : 0;
          if (impact > 90) { ball.vx *= 0.84; ball.vy *= 0.84; } // bounce scrub
          // Rolling resistance: linear + quadratic, lower on a wet pitch.
          const spd = Math.hypot(ball.vx, ball.vy);
          if (spd > 0) {
            const decel = (config.weather === 'RAIN' ? 150 : 235) + spd * 0.32;
            const next = Math.max(0, spd - decel * dt);
            ball.vx *= next / spd; ball.vy *= next / spd;
          }
        } else {
          const drag = Math.pow(0.86, dt); // air resistance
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
            taker.px = taker.x; taker.py = taker.y; taker.rx = taker.x; taker.ry = taker.y; taker.vx = 0; taker.vy = 0;
            ball.owner = taker; ball.x = taker.x; ball.y = taker.y; ball.z = 0; ball.vx = 0; ball.vy = 0; ball.shotBy = null;
            if (cornerTeam === 'HOME') controlled = home.indexOf(taker);
            setMessage(`Corner to ${cornerTeam === 'HOME' ? config.homeClub.name : config.awayClub.name}!`);
          }
          sound.whistle(1);
          return;
        }

        // Player interception / blocks / GK saves
        intercept: for (const team of [home, away]) for (const p of team) {
          const d = dist(p, ball);
          const isGK = p.role === 'GK';
          const reach = isGK ? 34 : 21;
          if (d > reach || ball.z > (isGK ? 74 : 46)) continue;
          if (ball.shotBy && ball.shotBy !== p.team && ballSpeed > 330) {
            if (isGK) {
              const saveChance = diff.gkReaction * (p.team === 'HOME' ? 1.12 : 1) - ballSpeed / 2600;
              p.diveT = 0.55;
              p.diveDir = ball.y >= p.y ? 1 : -1;
              p.vy += p.diveDir * 330; // full-stretch dive velocity
              p.vx += (p.team === 'HOME' ? 1 : -1) * 90;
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
            break intercept;
          }
          // First touch: slow balls stick, driven balls need control skill
          // and a body shape facing the pass, else they deflect away.
          const controlSkill = (p.char.pass + p.char.flair) / 2;
          const facing = ballSpeed > 1
            ? -((ball.vx / ballSpeed) * (p.team === 'HOME' ? 1 : -1))
            : 0;
          const controlChance = clamp(
            1.12 - ballSpeed / 720 + controlSkill / 420 + facing * 0.08,
            0.05, 0.98,
          );
          if (ballSpeed < 640 && Math.random() < controlChance) {
            ball.owner = p;
            ball.lastTouch = p.team;
            ball.shotBy = null;
            // Cushion the touch: ball keeps a little of its pace.
            ball.vx = p.vx + ball.vx * 0.18;
            ball.vy = p.vy + ball.vy * 0.18;
            if (p.team === 'HOME') controlled = home.indexOf(p);
            break intercept;
          }
          if (ballSpeed >= 300) {
            ball.vx = -ball.vx * 0.28 + p.vx * 0.5 + (Math.random() - 0.5) * 140;
            ball.vy = -ball.vy * 0.28 + p.vy * 0.5 + (Math.random() - 0.5) * 140;
            ball.lastTouch = p.team;
            ball.shotBy = null;
            break intercept;
          }
        }
      }
    };

    // ---------------- drawing ----------------
    // Pre-rendered stadium + 4 crowd-wave frames: the per-frame cost drops
    // from ~1,100 crowd rects + gradients to two drawImage calls.
    const buildLayers = () => {
      const make = () => {
        const c = document.createElement('canvas');
        c.width = Math.round(VIEW_W * renderScale);
        c.height = Math.round(VIEW_H * renderScale);
        const g = c.getContext('2d')!;
        g.setTransform(renderScale, 0, 0, renderScale, 0, 0);
        return { c, g };
      };
      const base = make();
      drawStadium(base.g, 0, null, config, crowd);
      staticLayer = base.c;
      crowdLayers = [0, 1, 2, 3].map((frame) => {
        const layer = make();
        // Crowd only: transparent elsewhere, composited over the base.
        for (const fan of crowd) {
          const fx = 44 + fan.x * (VIEW_W - 88);
          const fy = 72 + fan.y * 92 + Math.sin(frame * 1.7 + fan.ph) * 1.7;
          layer.g.fillStyle = fan.c;
          layer.g.globalAlpha = 0.55 + fan.y * 0.45;
          layer.g.fillRect(fx, fy, 3.4, 4.6);
        }
        layer.g.globalAlpha = 1;
        return layer.c;
      });
    };
    const drawStadiumCached = (now: number) => {
      if (!staticLayer || !crowdLayers) buildLayers();
      ctx.drawImage(staticLayer!, 0, 0, VIEW_W, VIEW_H);
      const frame = Math.floor(now / (celebrate > 0 ? 90 : 230)) % 4;
      const bounce = celebrate > 0 ? Math.abs(Math.sin(now / 130)) * -3 : 0;
      ctx.drawImage(crowdLayers![frame]!, 0, bounce, VIEW_W, VIEW_H);
    };

    const renderOrder: Player[] = [];
    let fogSprite: HTMLCanvasElement | null = null;
    const draw = (now: number) => {
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      drawStadiumCached(now);
      if (replay && replay.frames.length > 0) {
        const idx = Math.min(replay.frames.length - 1, Math.floor(replay.t * 10));
        const frame = replay.frames[idx]!;
        const ghosts: Player[] = [
          ...home.map((p, i) => ({ ...p, x: frame.home[i]?.x ?? p.x, y: frame.home[i]?.y ?? p.y, rx: frame.home[i]?.x ?? p.x, ry: frame.home[i]?.y ?? p.y, face: frame.home[i]?.face ?? p.face })),
          ...away.map((p, i) => ({ ...p, x: frame.away[i]?.x ?? p.x, y: frame.away[i]?.y ?? p.y, rx: frame.away[i]?.x ?? p.x, ry: frame.away[i]?.y ?? p.y, face: frame.away[i]?.face ?? p.face })),
        ].sort((a, b) => a.y - b.y);
        const liveRx = ball.rx; const liveRy = ball.ry; const liveRz = ball.rz;
        ball.rx = frame.ball.x; ball.ry = frame.ball.y; ball.rz = frame.ball.z;
        for (const p of ghosts) drawPlayer(ctx, p, false, now, config, ball, beastT);
        drawBall(ctx, ball);
        ball.rx = liveRx; ball.ry = liveRy; ball.rz = liveRz;
        ctx.fillStyle = 'rgba(4,10,18,.66)';
        ctx.fillRect(18, 206, 196, 34);
        ctx.fillStyle = '#f87171';
        ctx.beginPath(); ctx.arc(38, 223, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '900 19px "Barlow Condensed", Impact, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('REPLAY · SLOW-MO', 52, 230);
      } else {
        renderOrder.length = 0;
        for (const p of home) renderOrder.push(p);
        for (const p of away) renderOrder.push(p);
        renderOrder.sort((a, b) => a.ry - b.ry);
        for (const p of renderOrder) drawPlayer(ctx, p, p.team === 'HOME' && home.indexOf(p) === controlled, now, config, ball, beastT);
        drawBall(ctx, ball);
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
        if (!fogSprite) {
          fogSprite = document.createElement('canvas');
          fogSprite.width = 560; fogSprite.height = 560;
          const fg = fogSprite.getContext('2d')!;
          const grad = fg.createRadialGradient(280, 280, 20, 280, 280, 280);
          grad.addColorStop(0, 'rgba(226,238,240,.34)');
          grad.addColorStop(1, 'rgba(226,238,240,0)');
          fg.fillStyle = grad;
          fg.fillRect(0, 0, 560, 560);
        }
        for (let i = 0; i < 5; i++) {
          const fx = ((now / 90 + i * 260) % (VIEW_W + 420)) - 210;
          ctx.drawImage(fogSprite, fx - 280, 330 + (i % 3) * 90 - 280, 560, 560);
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
        const pos = project(me.rx, me.ry);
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

    const STEP = 1 / 60;
    let accumulator = 0;
    let prevBall = { x: ball.x, y: ball.y, z: ball.z, ref: ball as Ball };
    const tick = (nowMs: number) => {
      const frameDt = Math.min(0.1, Math.max(0, (nowMs - last) / 1000));
      last = nowMs;
      let alpha = 1;
      if (!pausedRef.current) {
        accumulator += frameDt;
        if (accumulator >= STEP) {
          // Snapshot pre-step positions for interpolation.
          for (const team of [home, away]) for (const p of team) { p.px = p.x; p.py = p.y; }
          prevBall = { x: ball.x, y: ball.y, z: ball.z, ref: ball };
          let steps = 0;
          while (accumulator >= STEP && steps < 3) {
            update(STEP, nowMs);
            accumulator -= STEP;
            steps += 1;
          }
          if (steps === 3) accumulator = 0; // drop backlog, never spiral
        }
        alpha = clamp(accumulator / STEP, 0, 1);
      }
      for (const team of [home, away]) {
        for (const p of team) {
          p.rx = p.px + (p.x - p.px) * alpha;
          p.ry = p.py + (p.y - p.py) * alpha;
        }
      }
      if (prevBall.ref === ball) {
        ball.rx = prevBall.x + (ball.x - prevBall.x) * alpha;
        ball.ry = prevBall.y + (ball.y - prevBall.y) * alpha;
        ball.rz = prevBall.z + (ball.z - prevBall.z) * alpha;
      } else {
        ball.rx = ball.x; ball.ry = ball.y; ball.rz = ball.z;
      }
      draw(nowMs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      resizeObs?.disconnect();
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
          <button type="button" className="icon-action" onClick={onFullscreen}
            aria-label="Enter fullscreen landscape">⛶</button>
          <button type="button" className="ghost-btn" onClick={onExit}>EXIT MATCH</button>
        </div>
      </div>

      <div className="pitch-wrap">
        <canvas ref={canvasRef} className="game-canvas" width={VIEW_W} height={VIEW_H}
          aria-label="5v5 football match in a floodlit stadium" />
        {banner && !paused && !finished && <div className="match-banner" key={banner + String(score.home) + String(score.away)}>{banner}</div>}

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

export default function GameCanvas({ mode, onExit, fullscreen = false }: {
  mode: string;
  onExit?: () => void;
  fullscreen?: boolean;
}) {
  const router = useRouter();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  if (!soundRef.current) soundRef.current = new SoundEngine();
  const sound = soundRef.current;
  const [config, setConfig] = useState<MatchConfig | null>(null);
  const [matchKey, setMatchKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [nextLabel, setNextLabel] = useState<string | null>(null);
  // Portrait touch devices get a rotate prompt; narrow desktop windows do not.
  const [portraitTouch, setPortraitTouch] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const check = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const portrait = window.innerHeight > window.innerWidth;
      setPortraitTouch(coarse && portrait);
      if (!portrait) setRotateDismissed(false);
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    document.addEventListener('fullscreenchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
      document.removeEventListener('fullscreenchange', check);
    };
  }, [fullscreen]);

  // Must be called from a user gesture (kick-off tap / fullscreen button).
  // iOS Safari: element fullscreen + orientation.lock are largely unsupported,
  // so every step is best-effort and the rotate prompt is the fallback.
  const enterFullscreen = useCallback(async () => {
    const el = shellRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement && el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      }
    } catch { /* unsupported / denied — stay in-page */ }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      };
      await orientation.lock?.('landscape');
    } catch { /* iOS Safari + desktop: no lock, rotate prompt covers it */ }
  }, []);

  const exitGame = useCallback(async () => {
    try {
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      orientation.unlock?.();
    } catch { /* noop */ }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* noop */ }
    if (onExit) onExit();
    else router.push('/');
  }, [onExit, router]);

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

  return (
    <div ref={shellRef} className={fullscreen ? 'play-shell' : undefined}>
      {!config ? (
        <SetupScreen
          mode={mode}
          sound={sound}
          progress={progress}
          onExit={exitGame}
          onFullscreen={enterFullscreen}
          onStart={(cfg) => {
            // Kick-off tap is the user gesture fullscreen/orientation need.
            if (fullscreen) void enterFullscreen();
            setConfig(cfg); setNextLabel(null); setMatchKey((k) => k + 1);
          }}
        />
      ) : (
        <Match
          key={matchKey}
          config={config}
          sound={sound}
          muted={muted}
          onToggleMute={toggleMute}
          onExit={exitGame}
          onFullscreen={enterFullscreen}
          onChangeTeams={() => setConfig(null)}
          onRematch={() => { setNextLabel(null); setMatchKey((k) => k + 1); }}
          onFinish={handleFinish}
          onNextMatch={handleNextMatch}
          nextLabel={nextLabel}
        />
      )}
      {fullscreen && portraitTouch && !rotateDismissed && (
        <div className="rotate-prompt" role="alertdialog" aria-label="Rotate your device">
          <div className="rotate-phone" aria-hidden="true">📱</div>
          <h2>ROTATE TO LANDSCAPE</h2>
          <p>Striker 5 is built for a wide stadium view — joystick left, actions right, whole pitch in sight.</p>
          <button type="button" className="primary-btn" onClick={() => void enterFullscreen()}>
            ⛶ FULLSCREEN + LANDSCAPE
          </button>
          <button type="button" className="ghost-btn rotate-anyway" onClick={() => setRotateDismissed(true)}>
            PLAY IN PORTRAIT ANYWAY
          </button>
        </div>
      )}
    </div>
  );
}
