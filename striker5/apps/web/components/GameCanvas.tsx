'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ARCHETYPES, BUILD_STAMP, CLUBS, DEFAULT_SETTINGS, DIFFICULTY_SETTINGS, FORMATIONS,
  type CameraMode, type GameSettings, type MatchConfig, type QualityMode,
} from './matchData';
import {
  ACHIEVEMENTS, applyResult, loadProgress, type MatchResult, type Progress,
} from './progression';
import { SoundEngine } from './sound';
import {
  GOAL_BOTTOM, GOAL_TOP, H, MATCH_SECONDS, VIEW_H, VIEW_W, W,
  clamp, dist, makeTeam,
  type Ball, type Player, type Team, type Vec,
} from './gameCore';
import { SetupScreen } from './SetupScreen';
import { MatchSettings } from './MatchSettings';
import { StrikerRenderer } from './threeRenderer';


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

function Match({ config, sound, muted, settings, onSettings, onToggleMute, onExit, onFullscreen, onChangeTeams, onRematch, onFinish, onNextMatch, nextLabel }: {
  config: MatchConfig;
  sound: SoundEngine;
  muted: boolean;
  settings: GameSettings;
  onSettings: (s: GameSettings) => void;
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
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pressed, setPressed] = useState<Record<string, boolean>>({});
  const cycleCameraRef = useRef<() => void>(() => {});

  const setPausedBoth = (p: boolean) => { pausedRef.current = p; setPaused(p); };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: StrikerRenderer | null = null;
    try {
      if (!canvas.getContext('webgl2') && !canvas.getContext('webgl')) throw new Error('WebGL unavailable');
      renderer = new StrikerRenderer(canvas, config);
    } catch {
      setMessage('⚠ WebGL is unavailable on this device/browser, so the 3D stadium cannot load. Try a modern browser with hardware acceleration enabled.');
      setBanner('3D UNAVAILABLE');
    }
    const resizeObs = typeof ResizeObserver !== 'undefined' && renderer
      ? new ResizeObserver(() => renderer?.resize(canvas)) : null;
    resizeObs?.observe(canvas);
    renderer?.setQuality(settingsRef.current.quality);
    let appliedQuality = settingsRef.current.quality;
    let minimapTick = 0;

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
    type Snap = { ball: { x: number; y: number; z: number }; home: Array<{ x: number; y: number; face: 1 | -1 }>; away: Array<{ x: number; y: number; face: 1 | -1 }> };
    let snapshots: Snap[] = [];
    let snapTimer = 0;
    let replay: { frames: Snap[]; t: number } | null = null;
    // penalty shootout state
    const pens = { round: 0, home: 0, away: 0, phase: 'aim' as 'aim' | 'flight' | 'aiAim' | 'aiFlight' | 'done', timer: 0, dive: 0, aiTarget: 0, sudden: false };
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

    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const crowdColors = ['#f8fafc', config.homeClub.accent, config.awayClub.accent, '#fbbf24', '#38bdf8', '#f472b6', '#a3e635'];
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

    const angleDiff = (a: number, b: number) => {
      let d = (b - a) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return d;
    };
    const steer = (p: Player, desVx: number, desVy: number, accel: number, dt: number) => {
      const desSpeed = Math.hypot(desVx, desVy);
      const curSpeed = Math.hypot(p.vx, p.vy);
      if (desSpeed > 12) {
        const want = Math.atan2(desVy, desVx);
        const turn = Math.abs(angleDiff(p.desiredHeading, want));
        if (turn > 0.72 && curSpeed > 42 && p.shuffleT <= 0) p.shuffleT = 0.32;
        p.desiredHeading = want;
      }
      const dvx = desVx - p.vx;
      const dvy = desVy - p.vy;
      const dv = Math.hypot(dvx, dvy);
      if (dv === 0) return;
      const braking = desSpeed < curSpeed * 0.72;
      const align = curSpeed > 20 && desSpeed > 20
        ? (p.vx * desVx + p.vy * desVy) / (curSpeed * desSpeed) : 1;
      const ratio = clamp(curSpeed / Math.max(60, desSpeed), 0, 1);
      const curve = braking ? 1.28 : 0.58 + Math.sin(Math.min(1, ratio) * Math.PI) * 0.62;
      const turnCost = clamp(0.42 + align * 0.58, 0.24, 1);
      const effAccel = accel * curve * (braking ? 1 : turnCost) * (p.stumbleT > 0 ? 0.45 : 1);
      const maxDelta = Math.min(effAccel * dt, dv * Math.min(1, dt * 7.5) + effAccel * dt * 0.35);
      p.vx += (dvx / dv) * maxDelta;
      p.vy += (dvy / dv) * maxDelta;
    };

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
          const spd = Math.hypot(p.vx, p.vy);
          const targetH = spd > 18 ? p.desiredHeading : p.heading;
          const maxTurn = (spd > 165 ? 3.4 : spd > 105 ? 4.6 : 6.4) * dt;
          p.heading += clamp(angleDiff(p.heading, targetH), -maxTurn, maxTurn);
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
          const nx = dx / d; const ny = dy / d;
          const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (closing > 0) {
            const impulse = closing * 0.42;
            a.vx -= nx * impulse; a.vy -= ny * impulse;
            b.vx += nx * impulse; b.vy += ny * impulse;
            if (closing > 118) { // heavy body contact: both stumble
              a.stumbleT = Math.max(a.stumbleT, 0.34);
              b.stumbleT = Math.max(b.stumbleT, 0.34);
            }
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
        const lead = through ? 85 : 20;
        const travel = clamp(dist(me, mate) / 380, 0.15, 0.9);
        const tx = clamp(mate.x + mate.vx * travel + (through ? 95 : 0), 30, W - 30);
        const ty = clamp(mate.y + mate.vy * travel, 30, H - 30);
        const d = Math.hypot(tx - ball.x, ty - ball.y);
        kickBall(me, tx, ty, clamp(d * 1.55 + lead, 250, through ? 480 : 420));
        ball.shotBy = null;
        me.reactT = 0.45;
        controlled = home.indexOf(mate);
        stats.passes += 1; pStat(me.char.name).passes += 1;
        if (mate.y < me.y - 40) tendencies.passUp += 1; else if (mate.y > me.y + 40) tendencies.passDown += 1;
        addBeast(0.03); addMomentum(2);
        setMessage(through ? `Through ball to ${mate.char.name}!` : `${mate.char.name} receives.`);
        sound.pass();
      } else if (through) {
        const target = ball.owner?.team === 'AWAY' ? ball.owner : ball;
        const dx = target.x - me.x; const dy = target.y - me.y;
        const d = Math.hypot(dx, dy) || 1;
        me.vx += (dx / d) * 118; me.vy += (dy / d) * 118;
        me.desiredHeading = Math.atan2(dy, dx);
        setMessage(`${me.char.name} presses!`);
        sound.click();
      } else {
        // Defending: tackle / lunge.
        const owner = ball.owner;
        me.tackleT = 0.38;
        if (owner && owner.team === 'AWAY') {
          const dx = owner.x - me.x; const dy = owner.y - me.y;
          const d = Math.hypot(dx, dy) || 1;
          me.vx += (dx / d) * 145; me.vy += (dy / d) * 145;
        }
        if (owner && owner.team === 'AWAY' && dist(me, owner) < 44 && owner.skillT <= 0) {
          const closing = Math.hypot(me.vx - owner.vx, me.vy - owner.vy);
          const chance = clamp(0.34 + me.char.tackle / 260 + closing / 950, 0.15, 0.92);
          if (Math.random() < chance) {
            if (Math.random() < 0.3) {
              ball.owner = null;
              ball.vx = me.vx * 0.7 + (Math.random() - 0.5) * 115;
              ball.vy = me.vy * 0.7 + (Math.random() - 0.5) * 115;
            } else {
              ball.owner = me;
            }
            ball.lastTouch = 'HOME'; ball.shotBy = null;
            owner.tackleT = 0.4; owner.stumbleT = 0.45; owner.reactT = 0.7; owner.vx *= 0.45; owner.vy *= 0.45;
            setMessage(`${me.char.name} wins it back!`);
            pStat(me.char.name).tackles += 1;
            addBeast(0.1); addMomentum(6);
            sound.tackle(); sound.crowdSwell(0.12, 1.2);
          } else {
            me.lungeCd = 0.7; me.stumbleT = 0.38;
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
      if (ball.owner !== me) {
        const target = ball.owner?.team === 'AWAY' ? ball.owner : ball;
        const dx = target.x - me.x; const dy = target.y - me.y;
        const d = Math.hypot(dx, dy) || 1;
        me.anim = 'STEPOVER'; me.animT = 0.35; me.skillT = 0.3; skillCd = 0.9;
        me.vx += (dx / d) * 150; me.vy += (dy / d) * 150;
        me.desiredHeading = Math.atan2(dy, dx);
        setMessage(`${me.char.name} hunts it down!`);
        sound.skill();
        return;
      }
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
      const burstBase = 168 + me.char.flair * 0.82 + (beastT > 0 ? 42 : 0);
      me.anim = skill; me.animT = 0.5;
      if (skill === 'NUTMEG' && nearestDef) {
        ball.owner = null;
        ball.vx = 305; ball.vy = (nearestDef.y - me.y) * 0.35; ball.shotBy = null;
        me.vx = burstBase * 1.05; me.vy = (me.y < nearestDef.y ? -1 : 1) * 105;
        if (nearestDef) nearestDef.tackleT = 0.6;
      } else if (skill === 'RAINBOW FLICK' && ball.owner === me) {
        ball.owner = null;
        ball.vx = dir.x * 240; ball.vy = dir.y * 150; ball.vz = 205; ball.shotBy = null;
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
      if (ball.owner?.team === 'AWAY') {
        const dx = ball.owner.x - me.x; const dy = ball.owner.y - me.y;
        const d = Math.hypot(dx, dy) || 1;
        me.tackleT = 0.34;
        me.vx += (dx / d) * 132; me.vy += (dy / d) * 132;
        me.desiredHeading = Math.atan2(dy, dx);
        setMessage(`${me.char.name} throws a block in!`);
        sound.tackle();
        return;
      }
      if (!ball.owner && dist(me, ball) < 44 && ball.z <= 16) {
        me.kickT = 0.36;
        kickBall(me, W - 60, clamp(ball.y + (me.y < H / 2 ? -70 : 70), 50, H - 50), 430, 55);
        ball.shotBy = null;
        setMessage(`${me.char.name} clears first time!`);
        sound.kick(0.55);
        return;
      }
      if (!ball.owner && dist(me, ball) < 52 && ball.z > 16) {
        const kind = ball.z > 52 ? 'BICYCLE KICK' : ball.z > 32 ? 'VOLLEY' : 'HEADER';
        me.anim = kind; me.animT = 0.6; me.kickT = 0.4;
        const targetY = H / 2 + (Math.random() * 2 - 1) * (kind === 'HEADER' ? 52 : 40);
        kickBall(me, W + 30, targetY, kind === 'HEADER' ? 430 : 560, kind === 'BICYCLE KICK' ? 65 : 22);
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
      if (!me || finishedGame || celebrate > 0 || replay || isPens) return;
      if (ball.owner !== me) {
        if (!ball.owner && dist(me, ball) < 46 && ball.z < 34) {
          me.kickT = 0.36;
          kickBall(me, W - 70, me.y < H / 2 ? 70 : H - 70, 360, 150);
          ball.shotBy = null;
          setMessage(`${me.char.name} chips it clear!`);
          sound.kick(0.45);
        } else {
          const target = ball.owner?.team === 'AWAY' ? ball.owner : ball;
          me.desiredHeading = Math.atan2(target.y - me.y, target.x - me.x);
          me.shuffleT = 0.32;
          setMessage(`${me.char.name} jockeys, goal-side.`);
          sound.click();
        }
        return;
      }
      const aim = inputVec();
      const corner = aim.y < -0.2 ? GOAL_TOP + 14 : aim.y > 0.2 ? GOAL_BOTTOM - 14 : (me.y < H / 2 ? GOAL_BOTTOM - 14 : GOAL_TOP + 14);
      kickBall(me, W + 24, corner + (corner < H / 2 ? -22 : 22), 405 + me.char.shot * 0.85, 68);
      ball.shotBy = 'HOME';
      ball.curve = (corner < H / 2 ? 1 : -1) * 125;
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
        const targetY = clamp(H / 2 + aim.y * 44 + (Math.random() * 2 - 1) * (power > 0.9 ? 34 : 12), GOAL_TOP - 30, GOAL_BOTTOM + 30);
        kickBall(taker, W + 26, targetY, 455 + power * 320, power * 92);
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
        H / 2 + aim.y * 40 + (Math.random() * 2 - 1) * spread,
        GOAL_TOP - 26, GOAL_BOTTOM + 26,
      );
      const longRange = me.x < W - 390;
      const speed = (405 + power * 345) * (longRange ? 1.12 : 1) * (beastT > 0 ? 1.14 : 1) * (clutchOn ? 1.05 : 1);
      kickBall(me, W + 30, targetY, speed, power * 138);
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
      if (key === 'v') cycleCameraRef.current();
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
      const desired = len < 4 ? 0 : speed * clamp(len / 52, 0.15, 1);
      const accel = 320 + p.char.pace * 2.1; // ~450-520 sim/s^2, realistic build-up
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
        steer(gkAway, 0, (H / 2 + Math.sin(performance.now() / 300) * 20 - gkAway.y) * 5, 560, dt);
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
        steer(gkHome, 0, aim.y * 140, 620, dt);
        integratePlayers(dt);
        pensMsgTimer -= dt;
        if (pensMsgTimer <= 0) {
          pensMsgTimer = 0.2;
          setMessage(`Their kick in ${Math.max(0, pens.timer).toFixed(1)}s — PASS dive up · SHOOT dive down · SKILL stay. Score: ${pens.home}–${pens.away}`);
        }
        if (pens.timer <= 0) {
          const taker = away[4]!;
          pens.aiTarget = clamp(H / 2 + (Math.random() * 2 - 1) * 58, GOAL_TOP + 6, GOAL_BOTTOM - 6);
          kickBall(taker, W + 26, pens.aiTarget, 610, 50);
          ball.shotBy = 'AWAY';
          pens.phase = 'aiFlight'; pens.timer = 0;
          sound.kick(0.7);
        }
        return;
      }
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      ball.z += ball.vz * dt; ball.vz -= 345 * dt;
      if (ball.z < 0) { ball.z = 0; ball.vz = 0; }
      ball.spin += dt * 9;
      ball.trail.unshift({ x: ball.x, y: ball.y, z: ball.z });
      if (ball.trail.length > 12) ball.trail.pop();
      pens.timer += dt;
      const defendingGK = pens.phase === 'flight' ? gkAway : gkHome;
      if (pens.phase === 'flight' && pens.timer > 0.12 && defendingGK.diveT <= 0) {
        defendingGK.diveT = 0.6;
        const guess = Math.random() < diff.gkReaction ? Math.sign(ball.y - H / 2) || 1 : (Math.random() < 0.5 ? -1 : 1);
        defendingGK.diveDir = guess;
        defendingGK.vy += guess * 285;
      }
      if (pens.phase === 'aiFlight' && pens.timer > 0.1 && defendingGK.diveT <= 0) {
        defendingGK.diveT = 0.6;
        defendingGK.diveDir = pens.dive;
        defendingGK.vy += pens.dive * 310;
      }
      integratePlayers(dt); // keeper dive travels, everyone else settles
      const crossed = ball.x > W - 16;
      const inGoal = ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 48;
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
        p.shuffleT = Math.max(0, p.shuffleT - dt);
        p.stumbleT = Math.max(0, p.stumbleT - dt);
        p.reactT = Math.max(0, p.reactT - dt);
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
      if (sprinting && aimLen > 0.1) staminaVal = Math.max(0, staminaVal - dt * 0.19);
      else staminaVal = Math.min(1, staminaVal + dt * 0.11);
      uiTick += dt;
      if (uiTick > 0.05) {
        uiTick = 0;
        setStamina(staminaVal);
        setCharge(chargePower >= 0 ? chargePower : 0);
        if (beastT > 0) setBeast(beastMeter);
      }

      if (sprinting && aimLen > 0.1) tendencies.sprint += dt;
      const paceMul = 0.9 + me.char.pace / 520;
      const hasBall = ball.owner === me;
      const jogSpeed = (hasBall ? 112 : 128) * paceMul * (beastT > 0 ? 1.14 : 1) * (clutchOn ? 1.05 : 1) * (1 + momentumVal / 900);
      const tier = aimLen <= 0.3 ? 0.34 + aimLen * 0.9
        : aimLen <= 0.72 ? 0.61 + (aimLen - 0.3) * 0.93
        : 1 + (aimLen - 0.72) * 0.42;
      const speed = sprinting
        ? jogSpeed * (hasBall ? 1.3 : 1.42)
        : jogSpeed * tier;
      if (me.skillT > 0) {
        const drag = Math.pow(0.16, dt);
        me.vx *= drag; me.vy *= drag;
        if (aimLen > 0.08) steer(me, aim.x * speed, aim.y * speed, 300, dt);
      } else if (aimLen > 0.08 && me.lungeCd <= 0) {
        const curSpeed = Math.hypot(me.vx, me.vy);
        const align = curSpeed > 30 ? (me.vx * aim.x + me.vy * aim.y) / curSpeed : 1;
        const turnFactor = clamp(0.34 + align * 0.66, 0.2, 1);
        const accel = (hasBall ? 430 : 520) * turnFactor * (sprinting ? 0.72 : 1) * (aimLen < 0.3 ? 0.72 : 1);
        steer(me, aim.x * speed, aim.y * speed, accel, dt);
      } else {
        steer(me, 0, 0, me.lungeCd > 0 ? 380 : 760, dt);
      }

      // --- home teammates AI ---
      const homeHasBall = ball.owner?.team === 'HOME';
      home.forEach((p, i) => {
        if (i === controlled) return;
        if (ball.owner === p) {
          moveToward(p, { x: W - 90, y: H / 2 + Math.sin(now / 620 + i) * 70 }, 116, dt);
          if (p.x > W - 300 && Math.random() < dt * 0.8) {
            kickBall(p, W + 30, H / 2 + (Math.random() * 72 - 36), 495, 42);
            ball.shotBy = 'HOME';
            setMessage(`${p.char.name} shoots!`);
            sound.kick(0.6);
          } else if (Math.random() < dt * 0.35) {
            const mate = nearest(home.slice(1), p, p);
            if (mate) { kickBall(p, mate.x, mate.y, 315); ball.shotBy = null; sound.pass(); }
          }
          return;
        }
        if (p.role === 'GK') {
          const rush = !ball.owner && ball.x < 190 && dist(p, ball) < 150;
          moveToward(p, rush ? ball : { x: 54, y: clamp(ball.y, GOAL_TOP - 6, GOAL_BOTTOM + 6) }, rush ? 136 : 126, dt);
          return;
        }
        const looseChaser = !ball.owner ? nearest(home.slice(1), ball) : undefined;
        if (p === looseChaser && dist(p, ball) > 26) {
          moveToward(p, { x: ball.x + ball.vx * 0.16, y: ball.y + ball.vy * 0.16 }, 132, dt);
          return;
        }
        const push = homeHasBall ? (p.role === 'FWD' ? 150 : p.role === 'MID' ? 95 : 45) : 0;
        let tx = p.home.x + (ball.x - W / 2) * 0.24 + push;
        let ty = p.home.y + (ball.y - H / 2) * 0.2;
        if (homeHasBall && ball.owner) {
          const side = p.home.y < H / 2 ? -1 : 1;
          const laneY = clamp(ball.owner.y + side * (118 + (p.role === 'FWD' ? 34 : 0)), 48, H - 48);
          const laneX = clamp(ball.owner.x + (p.role === 'FWD' ? 150 : p.role === 'MID' ? 72 : -58), 70, W - 70);
          const open = Math.min(...away.slice(1).map((d) => dist(d, { x: laneX, y: laneY })));
          const wgt = clamp(open / 150, 0.25, 0.82);
          tx = tx * (1 - wgt) + laneX * wgt;
          ty = ty * (1 - wgt) + laneY * wgt;
          if (dist(p, ball.owner) < 92) tx -= 46; // don't crowd the carrier
        }
        moveToward(p, { x: clamp(tx, 40, W - 60), y: clamp(ty, 36, H - 36) }, homeHasBall ? 118 : 110, dt);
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
            kickBall(p, -30, H / 2 + err, 490, 40);
            ball.shotBy = 'AWAY';
            setMessage(`${p.char.name} shoots for ${config.awayClub.name}!`);
            sound.kick(0.6);
            sound.crowdSwell(0.13, 1.4);
          } else if (aiPassTimer <= 0 && Math.random() < diff.aiPassChance) {
            const mate = nearest(away.slice(1), p, p);
            if (mate && mate.x < p.x + 160) {
              kickBall(p, mate.x, mate.y, 330);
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
          moveToward(p, rush ? ball : { x: W - 54, y: clamp(ball.y + shotBias, GOAL_TOP - 6, GOAL_BOTTOM + 6) }, rush ? 136 : 118 + diff.gkReaction * 26, dt);
          return;
        }
        if (p === awayPresser && ball.owner?.team !== 'AWAY') {
          const sprintHeavy = tendencies.play > 12 && tendencies.sprint / Math.max(1, tendencies.play) > 0.22;
          const skillHeavy = tendencies.skill >= 4;
          const waveBoost = config.gameMode === 'SURVIVAL' ? (wave - 1) * 5 : 0;
          let pressTarget: Vec;
          let pressSpeed = diff.aiSpeed + 12 + waveBoost;
          if (!ball.owner) {
            pressTarget = { x: ball.x + ball.vx * 0.15, y: ball.y + ball.vy * 0.15 };
          } else if (ball.owner.team === 'HOME') {
            // Jockey goal-side at arm's length instead of diving in:
            const c = ball.owner;
            const gx = c.x + 44; // goal-side (their goal is right)
            const gy = c.y + clamp(p.y - c.y, -34, 34);
            const gap = dist(p, c);
            pressTarget = gap > 86
              ? { x: gx, y: gy }
              : { x: gx + (sprintHeavy ? 22 : 0), y: gy };
            pressSpeed = gap > 110 ? diff.aiSpeed + 18 + waveBoost
              : gap > 58 ? diff.aiSpeed * 0.92
              : Math.max(58, Math.hypot(c.vx, c.vy) * 0.96); // mirror carrier
            if (skillHeavy && gap < 62) pressSpeed *= 0.82;
          } else {
            pressTarget = { x: p.home.x, y: p.home.y };
          }
          moveToward(p, pressTarget, pressSpeed, dt);
          // AI tackle attempt
          const carrierVulnerable = dist(me, ball) > 24 || Math.hypot(me.vx, me.vy) < 62 || me.shuffleT > 0;
          if (ball.owner === me && dist(p, me) < 36 && me.skillT <= 0 && carrierVulnerable && Math.random() < dt * diff.aiTackle * 1.35) {
            p.tackleT = 0.38;
            const dx = me.x - p.x; const dy = me.y - p.y;
            const d = Math.hypot(dx, dy) || 1;
            p.vx += (dx / d) * 138; p.vy += (dy / d) * 138;
            if (Math.random() < 0.35) {
              ball.owner = null;
              ball.vx = p.vx * 0.65 + (Math.random() - 0.5) * 110;
              ball.vy = p.vy * 0.65 + (Math.random() - 0.5) * 110;
            } else {
              ball.owner = p;
            }
            ball.lastTouch = 'AWAY'; ball.shotBy = null;
            me.vx *= 0.5; me.vy *= 0.5; me.stumbleT = 0.45; me.reactT = 0.7;
            setMessage(`${p.char.name} steals it!`);
            sound.tackle();
          }
        } else {
          const drop = ball.owner?.team === 'HOME' ? -55 : 30;
          const passBias = tendencies.passUp > tendencies.passDown + 2 ? -34 : tendencies.passDown > tendencies.passUp + 2 ? 34 : 0;
          let ax = p.home.x + (ball.x - W / 2) * 0.22 + drop;
          let ay = p.home.y + (ball.y - H / 2) * 0.18 + passBias;
          if (ball.owner?.team === 'AWAY') {
            const side = p.home.y < H / 2 ? -1 : 1;
            ax = ax * 0.45 + clamp(ball.owner.x - (p.role === 'FWD' ? 130 : 55), 60, W - 60) * 0.55;
            ay = ay * 0.45 + clamp(ball.owner.y + side * 112, 48, H - 48) * 0.55;
          } else if (ball.owner?.team === 'HOME') {
            // Mark the nearest home runner goal-side.
            const mark = nearest(home.slice(1), p, ball.owner);
            if (mark && dist(p, mark) < 190) {
              ax = ax * 0.55 + (mark.x + 30) * 0.45;
              ay = ay * 0.55 + mark.y * 0.45;
            }
          }
          moveToward(p, {
            x: clamp(ax, 60, W - 40),
            y: clamp(ay, 36, H - 36),
          }, diff.aiSpeed * 0.84 + (config.gameMode === 'SURVIVAL' ? (wave - 1) * 4 : 0), dt);
        }
      });

      integratePlayers(dt);

      // --- ball possession / dribbling ---
      if (ball.owner) {
        const o = ball.owner;
        const oSpeed = Math.hypot(o.vx, o.vy);
        let dirx: number = o.face; let diry = 0;
        if (o === me && aimLen > 0.1) { dirx = aim.x; diry = aim.y; }
        else if (oSpeed > 24) { dirx = o.vx / oSpeed; diry = o.vy / oSpeed; }
        // close control keeps it tight. Ball chases the touch point with
        // spring physics so turns and stops look natural.
        // Touches land on stride beats: ball rolls ahead, then is met by
        // the far side from the nearest opponent.
        const strideBeat = 0.5 + 0.5 * Math.sin(o.runPhase * 2);
        const baseKnock = o === me && sprinting ? 21 : oSpeed > 150 ? 17 : oSpeed > 82 ? 13.5 : 10.5;
        const knock = baseKnock * (0.82 + strideBeat * 0.34);
        const footSide = Math.sin(o.runPhase) >= 0 ? 1 : -1;
        let tx = o.x + dirx * knock - diry * footSide * 4.5;
        let ty = o.y + diry * knock + dirx * footSide * 4.5;
        const opp = nearest(o.team === 'HOME' ? away.slice(1) : home.slice(1), o);
        if (opp && dist(opp, o) < 74) {
          const awayFromOpp = Math.atan2(o.y - opp.y, o.x - opp.x);
          tx += Math.cos(awayFromOpp) * 6;
          ty += Math.sin(awayFromOpp) * 6;
        }
        const spring = o.skillT > 0 ? 16 : 13.5;
        const blend = Math.min(1, dt * (oSpeed > 140 ? 11 : 15));
        ball.vx += ((tx - ball.x) * spring + o.vx - ball.vx) * blend;
        ball.vy += ((ty - ball.y) * spring + o.vy - ball.vy) * blend;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z = 0; ball.vz = 0;
        ball.spin += oSpeed * dt * 0.04;
        if (ball.trail.length) ball.trail.length = 0;
        // Heavy touch at full sprint can run away from you.
        if (dist(o, ball) > 46 && o.skillT <= 0) {
          ball.owner = null; ball.shotBy = null;
          setMessage('Heavy touch — ball runs loose!');
        }
      } else {
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;
        ball.z += ball.vz * dt;
        ball.vz -= 345 * dt;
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
          const spd = Math.hypot(ball.vx, ball.vy);
          if (spd > 0) {
            const decel = (config.weather === 'RAIN' ? 105 : 165) + spd * 0.3;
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
            if (Math.hypot(ball.x - gx, ball.y - gy) < 13 && ball.z < 50) {
              ball.vx = -ball.vx * 0.55;
              ball.vy += (ball.y < gy ? -1 : 1) * 130;
              ball.x += ball.vx * 0.02;
              setMessage('OFF THE POST!');
              sound.post(); sound.crowdSwell(0.18, 1.8);
            }
          }
        }

        // Goals
        if (ball.x > W - 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 48) { goalScored('HOME'); return; }
        if (ball.x < 14 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM && ball.z < 48) { goalScored('AWAY'); return; }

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
          const reach = isGK ? 30 : 19;
          if (d > reach || ball.z > (isGK ? 54 : 40)) continue;
          if (ball.shotBy && ball.shotBy !== p.team && ballSpeed > 285) {
            if (isGK) {
              const saveChance = diff.gkReaction * (p.team === 'HOME' ? 1.12 : 1) - ballSpeed / 2600;
              p.diveT = 0.55;
              p.diveDir = ball.y >= p.y ? 1 : -1;
              p.vy += p.diveDir * 245; // full-stretch dive velocity
              p.vx += (p.team === 'HOME' ? 1 : -1) * 65;
              if (Math.random() < saveChance) {
                ball.vx = -ball.vx * 0.34 + (p.team === 'HOME' ? 145 : -145);
                ball.vy = (ball.y - H / 2) * 2.0 + (Math.random() - 0.5) * 120;
                ball.vz = 92;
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
              ball.vx = -ball.vx * 0.3 + (Math.random() - 0.5) * 165;
              ball.vy = -ball.vy * 0.3 + (Math.random() - 0.5) * 165;
              ball.shotBy = null;
              ball.lastTouch = p.team;
              setMessage(`Blocked by ${p.char.name}!`);
              sound.tackle();
            }
            break intercept;
          }
          // and a body shape facing the pass, else they deflect away.
          const controlSkill = (p.char.pass + p.char.flair) / 2;
          const facing = ballSpeed > 1
            ? -((ball.vx / ballSpeed) * (p.team === 'HOME' ? 1 : -1))
            : 0;
          const controlChance = clamp(
            1.12 - ballSpeed / 560 + controlSkill / 420 + facing * 0.08,
            0.05, 0.98,
          );
          if (ballSpeed < 500 && Math.random() < controlChance) {
            ball.owner = p;
            ball.lastTouch = p.team;
            ball.shotBy = null;
            // Cushion the touch: ball keeps a little of its pace.
            ball.vx = p.vx + ball.vx * 0.18;
            ball.vy = p.vy + ball.vy * 0.18;
            if (p.team === 'HOME') controlled = home.indexOf(p);
            break intercept;
          }
          if (ballSpeed >= 240) {
            ball.vx = -ball.vx * 0.28 + p.vx * 0.5 + (Math.random() - 0.5) * 105;
            ball.vy = -ball.vy * 0.28 + p.vy * 0.5 + (Math.random() - 0.5) * 105;
            ball.lastTouch = p.team;
            ball.shotBy = null;
            break intercept;
          }
        }
      }
    };
    const draw = (now: number) => {
      if (!renderer) return;
      let replayFrame = null;
      if (replay && replay.frames.length > 0) {
        const idx = Math.min(replay.frames.length - 1, Math.floor(replay.t * 10));
        replayFrame = replay.frames[idx]!;
      }
      renderer.render({
        home, away, ball, controlled, chargePower, celebrate, beastT, now, cameraMode: settingsRef.current.camera,
        replayFrame, confetti,
      });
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
      if (renderer && settingsRef.current.quality !== appliedQuality) {
        appliedQuality = settingsRef.current.quality;
        renderer.setQuality(appliedQuality);
        renderer.resize(canvas);
      }
      minimapTick += frameDt;
      if (settingsRef.current.minimap && minimapTick > 0.08) {
        minimapTick = 0;
        const mc = minimapRef.current;
        const g = mc?.getContext('2d');
        if (mc && g) {
          const mw = mc.width; const mh = mc.height;
          g.clearRect(0, 0, mw, mh);
          g.fillStyle = 'rgba(8,32,20,.82)'; g.fillRect(0, 0, mw, mh);
          g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.4;
          g.strokeRect(5, 5, mw - 10, mh - 10);
          g.beginPath(); g.moveTo(mw / 2, 5); g.lineTo(mw / 2, mh - 5); g.stroke();
          g.beginPath(); g.arc(mw / 2, mh / 2, mh * 0.2, 0, Math.PI * 2); g.stroke();
          g.strokeRect(5, mh * 0.28, mw * 0.13, mh * 0.44);
          g.strokeRect(mw - 5 - mw * 0.13, mh * 0.28, mw * 0.13, mh * 0.44);
          const dot = (x: number, y: number, color: string, r: number, ring = false) => {
            const cx = 5 + (x / W) * (mw - 10); const cy = 5 + (y / H) * (mh - 10);
            if (ring) { g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.arc(cx, cy, r + 2.4, 0, Math.PI * 2); g.stroke(); }
            g.fillStyle = color; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
          };
          away.forEach((pl) => dot(pl.rx, pl.ry, config.awayClub.accent, 3.4));
          home.forEach((pl, i) => dot(pl.rx, pl.ry, config.homeClub.accent, i === controlled ? 4.2 : 3.4, i === controlled));
          dot(ball.rx, ball.ry, '#ffffff', 3);
        }
      }
      draw(nowMs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      resizeObs?.disconnect();
      renderer?.dispose();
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
    const dead = 0.12;
    const mag = Math.min(1, len);
    const scaled = mag <= dead ? 0 : (mag - dead) / (1 - dead);
    inputRef.current.x = mag > 0 ? (dx / (mag || 1)) * scaled : 0;
    inputRef.current.y = mag > 0 ? (dy / (mag || 1)) * scaled : 0;
    setJoyKnob({ x: dx, y: dy, active: true });
  };
  const joyEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointer.current !== e.pointerId) return;
    joyPointer.current = null;
    inputRef.current.x = 0;
    inputRef.current.y = 0;
    setJoyKnob({ x: 0, y: 0, active: false });
  };

  const btnFireRef = useRef<Record<string, number>>({});
  const holdBtn = (name: string, down: () => void, up?: () => void) => {
    // Pointer + touch fallback, deduped (iOS Safari).
    const fireDown = () => {
      const now = performance.now();
      if (now - (btnFireRef.current[name] ?? 0) < 350) return;
      btnFireRef.current[name] = now;
      setPressed((prev) => ({ ...prev, [name]: true }));
      sound.unlock();
      down();
    };
    const fireUp = () => {
      const now = performance.now();
      if (now - (btnFireRef.current[`${name}-up`] ?? 0) < 350) return;
      btnFireRef.current[`${name}-up`] = now;
      setPressed((prev) => ({ ...prev, [name]: false }));
      up?.();
    };
    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* iOS */ }
        fireDown();
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => { e.preventDefault(); fireUp(); },
      onPointerCancel: fireUp,
      onTouchStart: (e: React.TouchEvent<HTMLButtonElement>) => { e.preventDefault(); fireDown(); },
      onTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => { e.preventDefault(); fireUp(); },
      onTouchCancel: fireUp,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    };
  };
  const btnCls = (name: string, extra: string) =>
    `touch-btn ${extra}${pressed[name] ? ' btn-pressed' : ''}`;
  const cycleCamera = () => {
    const order: CameraMode[] = ['BROADCAST', 'CLOSE', 'BEHIND'];
    const next = order[(order.indexOf(settings.camera) + 1) % order.length]!;
    onSettings({ ...settings, camera: next });
    setMessage(`📷 Camera: ${next === 'BEHIND' ? 'BEHIND PLAYER' : next}`);
    sound.unlock(); sound.click();
  };
  cycleCameraRef.current = cycleCamera;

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
          <button type="button" className="icon-action" onClick={cycleCamera}
            aria-label={`Camera: ${settings.camera}. Tap to change`}>📷</button>
          <button type="button" className="icon-action"
            onClick={() => { setPausedBoth(true); setSettingsOpen(true); }}
            aria-label="Open settings">⚙️</button>
          <button type="button" className="icon-action" onClick={onFullscreen}
            aria-label="Toggle fullscreen landscape">⛶</button>
          <button type="button" className="ghost-btn" onClick={onExit}>EXIT MATCH</button>
        </div>
      </div>

      <div className="pitch-wrap">
        <canvas ref={canvasRef} className="game-canvas" width={VIEW_W} height={VIEW_H}
          aria-label="5v5 football match in a floodlit stadium" />
        {banner && !paused && !finished && <div className="match-banner" key={banner + String(score.home) + String(score.away)}>{banner}</div>}

        {settings.minimap && (
          <canvas ref={minimapRef} className="minimap" width={196} height={118}
            aria-label="Minimap: your team, opponents and ball" />
        )}

        {/* touch / mouse controls overlay */}
        <div
          className={`joystick${joyKnob.active ? ' joy-active' : ''}`}
          role="application"
          aria-label="Analogue joystick"
          onPointerDown={(e) => {
            e.preventDefault();
            sound.unlock();
            joyPointer.current = e.pointerId;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* iOS */ }
            joyMove(e);
          }}
          onPointerMove={joyMove}
          onPointerUp={joyEnd}
          onPointerCancel={joyEnd}
          onTouchStart={(e) => { if (joyPointer.current !== null) return; e.preventDefault(); sound.unlock();
            const t = e.changedTouches[0]; if (!t) return; joyPointer.current = t.identifier;
            joyMove({ pointerId: t.identifier, clientX: t.clientX, clientY: t.clientY, currentTarget: e.currentTarget } as React.PointerEvent<HTMLDivElement>); }}
          onTouchMove={(e) => { const t = Array.from(e.changedTouches).find((x) => x.identifier === joyPointer.current);
            if (t) joyMove({ pointerId: t.identifier, clientX: t.clientX, clientY: t.clientY, currentTarget: e.currentTarget } as React.PointerEvent<HTMLDivElement>); }}
          onTouchEnd={(e) => { const t = Array.from(e.changedTouches).find((x) => x.identifier === joyPointer.current);
            if (t) joyEnd({ pointerId: t.identifier } as React.PointerEvent<HTMLDivElement>); }}
          onTouchCancel={(e) => { const t = Array.from(e.changedTouches).find((x) => x.identifier === joyPointer.current);
            if (t) joyEnd({ pointerId: t.identifier } as React.PointerEvent<HTMLDivElement>); }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="joy-knob" style={{
            transform: `translate(calc(-50% + ${joyKnob.x * 34}px), calc(-50% + ${joyKnob.y * 34}px))`,
          }} />
        </div>

        <div className="touch-actions">
          <button type="button" className={btnCls('switch','btn-switch')} aria-label="Switch player" {...holdBtn('switch', () => actionsRef.current?.switchPlayer())}>SWITCH</button>
          <button type="button" className={btnCls('skill','btn-skill')} aria-label="Skill move or press" {...holdBtn('skill', () => actionsRef.current?.skill())}>SKILL</button>
          <button type="button" className={btnCls('through','btn-through')} aria-label="Through ball or pressure" {...holdBtn('through', () => actionsRef.current?.through())}>THROUGH</button>
          <button type="button" className={btnCls('sprint','btn-sprint')} aria-label="Hold to sprint"
            {...holdBtn('sprint', () => { inputRef.current.sprint = true; }, () => { inputRef.current.sprint = false; })}>SPRINT<br />&amp; SKILL</button>
          <button type="button" className={btnCls('pass','btn-pass')} aria-label="Pass or tackle" {...holdBtn('pass', () => actionsRef.current?.pass())}>PASS</button>
          <button type="button" className={btnCls('finesse','btn-finesse')} aria-label="Finesse shot or chip clearance" {...holdBtn('finesse', () => actionsRef.current?.finesse())}>FINESSE</button>
          <button type="button" className={btnCls('shoot','btn-shoot')} aria-label="Hold to charge shot, release to shoot"
            {...holdBtn('shoot', () => actionsRef.current?.shootDown(), () => actionsRef.current?.shootUp())}>SHOOT</button>
        </div>

        {settingsOpen && (
          <MatchSettings settings={settings} muted={muted} onChange={onSettings}
            onToggleMute={() => { sound.unlock(); onToggleMute(); }}
            onClose={() => { setSettingsOpen(false); if (!finished) setPausedBoth(false); }} />
        )}
        {(paused || finished) && !settingsOpen && (
          <div className="match-overlay">
            <h3>{finished ? result : 'PAUSED'}</h3>
            <p>
              {config.homeClub.name} {score.home}–{score.away} {config.awayClub.name} · {BUILD_STAMP}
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
              <button type="button" className="ghost-btn overlay-ghost" onClick={() => setSettingsOpen(true)}>⚙️ SETTINGS / CAMERA</button>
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
  const [settings, setSettings] = useState<GameSettings>(() => {
    try {
      const raw = (typeof window === 'undefined' ? null : window.localStorage.getItem('striker5-settings'));
      return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<GameSettings>) } : DEFAULT_SETTINGS;
    } catch { return DEFAULT_SETTINGS; }
  });
  const updateSettings = (next: GameSettings) => {
    setSettings(next);
    sound.setVolume(next.volume);
    try { window.localStorage.setItem('striker5-settings', JSON.stringify(next)); } catch { /* private mode */ }
  };
  useEffect(() => { sound.setVolume(settings.volume); }, [settings.volume, sound]);
  const [progress, setProgress] = useState<Progress>(() => loadProgress());
  const [nextLabel, setNextLabel] = useState<string | null>(null);
  const [portraitTouch, setPortraitTouch] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const check = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const portrait = window.innerHeight > window.innerWidth;
      setPortraitTouch(coarse && portrait);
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

  // so every step is best-effort and the rotate prompt is the fallback.
  const enterFullscreen = useCallback(async () => {
    const el = shellRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      if (el.requestFullscreen) {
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
          settings={settings}
          onSettings={updateSettings}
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
          <button type="button" className="primary-btn" onClick={() => { setRotateDismissed(true); void enterFullscreen(); }}>
            ⛶ FULLSCREEN + LANDSCAPE (OR TAP TO PLAY)
          </button>
          <button type="button" className="ghost-btn rotate-anyway" onClick={() => setRotateDismissed(true)}>
            PLAY IN PORTRAIT ANYWAY
          </button>
        </div>
      )}
    </div>
  );
}
