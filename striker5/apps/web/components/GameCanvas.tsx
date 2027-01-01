'use client';

import { useEffect, useRef, useState } from 'react';

type Vec = { x: number; y: number };
type Player = Vec & { home: Vec; team: 'HOME' | 'AWAY'; role: string };

const W = 960;
const H = 540;
const GOAL_TOP = H / 2 - 62;
const GOAL_BOTTOM = H / 2 + 62;

function makeTeam(team: 'HOME' | 'AWAY'): Player[] {
  const dir = team === 'HOME' ? 1 : -1;
  const base = team === 'HOME' ? 0 : W;
  const spots: Array<[number, number, string]> = [
    [52, H / 2, 'GK'],
    [205, 145, 'DEF'],
    [205, 395, 'DEF'],
    [355, H / 2, 'MID'],
    [445, H / 2, 'FWD'],
  ];
  return spots.map(([x, y, role]) => {
    const px = base + dir * x;
    return { x: px, y, home: { x: px, y }, team, role };
  });
}

export default function GameCanvas({ mode, onExit }: { mode: string; onExit: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const touchRef = useRef<Vec>({ x: 0, y: 0 });
  const [score, setScore] = useState({ home: 0, away: 0 });
  const [seconds, setSeconds] = useState(120);
  const [message, setMessage] = useState('Kick-off! WASD / arrows to move, X pass or tackle, Space shoot, Q switch.');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let home = makeTeam('HOME');
    let away = makeTeam('AWAY');
    let controlled = 4;
    let ball: Vec & { vx: number; vy: number; owner: Player | null } = {
      x: W / 2, y: H / 2, vx: 0, vy: 0, owner: home[4] ?? null,
    };
    let homeScore = 0;
    let awayScore = 0;
    let timeLeft = 120;
    let last = performance.now();
    let raf = 0;
    let finished = false;

    const resetKickoff = (conceded: 'HOME' | 'AWAY') => {
      home = makeTeam('HOME');
      away = makeTeam('AWAY');
      controlled = 4;
      ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, owner: conceded === 'HOME' ? home[4]! : away[4]! };
    };

    const nearest = (players: Player[], p: Vec, exclude?: Player) =>
      players.filter((x) => x !== exclude).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];

    const shoot = () => {
      const owner = ball.owner;
      if (!owner || owner.team !== 'HOME') return;
      const targetY = H / 2 + (Math.random() * 70 - 35);
      const dx = W - owner.x;
      const dy = targetY - owner.y;
      const len = Math.hypot(dx, dy) || 1;
      ball.owner = null;
      ball.vx = (dx / len) * 620;
      ball.vy = (dy / len) * 620;
      setMessage('Shot!');
    };

    const passOrTackle = () => {
      const me = home[controlled];
      if (!me) return;
      if (ball.owner === me) {
        const mate = nearest(home.slice(1), me, me);
        if (!mate) return;
        const dx = mate.x - ball.x;
        const dy = mate.y - ball.y;
        const len = Math.hypot(dx, dy) || 1;
        ball.owner = null;
        ball.vx = (dx / len) * 430;
        ball.vy = (dy / len) * 430;
        controlled = home.indexOf(mate);
        setMessage('Pass played.');
      } else if (ball.owner?.team === 'AWAY' && Math.hypot(ball.owner.x - me.x, ball.owner.y - me.y) < 42) {
        ball.owner = me;
        setMessage('Tackle won!');
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      if (e.repeat) return;
      keysRef.current.add(key);
      if (key === ' ') shoot();
      if (key === 'x') passOrTackle();
      if (key === 'q') {
        const outfield = home.slice(1);
        const next = nearest(outfield, ball, home[controlled]);
        if (next) controlled = home.indexOf(next);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const moveToward = (p: Player, target: Vec, speed: number, dt: number) => {
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const len = Math.hypot(dx, dy);
      if (len < 2) return;
      const step = Math.min(len, speed * dt);
      p.x += (dx / len) * step;
      p.y += (dy / len) * step;
    };

    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#123d2b';
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = i % 2 ? '#15452f' : '#123d2b';
        ctx.fillRect((W / 12) * i, 0, W / 12, H);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, W - 48, H - 48);
      ctx.beginPath(); ctx.moveTo(W / 2, 24); ctx.lineTo(W / 2, H - 24); ctx.stroke();
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 72, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeRect(24, H / 2 - 120, 110, 240);
      ctx.strokeRect(W - 134, H / 2 - 120, 110, 240);
      ctx.fillStyle = '#fff';
      ctx.fillRect(8, GOAL_TOP, 16, GOAL_BOTTOM - GOAL_TOP);
      ctx.fillRect(W - 24, GOAL_TOP, 16, GOAL_BOTTOM - GOAL_TOP);

      const drawPlayer = (p: Player, index: number) => {
        const isControlled = p.team === 'HOME' && index === controlled;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isControlled ? 19 : 16, 0, Math.PI * 2);
        ctx.fillStyle = p.team === 'HOME' ? '#b8f34b' : '#4d8dff';
        ctx.fill();
        ctx.lineWidth = isControlled ? 4 : 2;
        ctx.strokeStyle = isControlled ? '#fff' : 'rgba(0,0,0,.45)';
        ctx.stroke();
        ctx.fillStyle = '#10170c';
        ctx.font = '900 9px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.role, p.x, p.y);
      };
      home.forEach(drawPlayer);
      away.forEach(drawPlayer);
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.strokeStyle = '#111';
      ctx.stroke();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      if (!finished) {
        timeLeft = Math.max(0, timeLeft - dt);
        setSeconds(Math.ceil(timeLeft));
        if (timeLeft <= 0) {
          finished = true;
          setMessage(homeScore > awayScore ? 'Full time — you win!' : homeScore < awayScore ? 'Full time — defeat. Run it back.' : 'Full time — draw.');
        }

        const me = home[controlled];
        if (me) {
          let dx = touchRef.current.x;
          let dy = touchRef.current.y;
          if (keysRef.current.has('a') || keysRef.current.has('arrowleft')) dx -= 1;
          if (keysRef.current.has('d') || keysRef.current.has('arrowright')) dx += 1;
          if (keysRef.current.has('w') || keysRef.current.has('arrowup')) dy -= 1;
          if (keysRef.current.has('s') || keysRef.current.has('arrowdown')) dy += 1;
          const len = Math.hypot(dx, dy);
          if (len > 0) {
            const speed = keysRef.current.has('shift') ? 285 : 205;
            me.x += (dx / len) * speed * dt;
            me.y += (dy / len) * speed * dt;
          }
        }

        home.forEach((p, i) => {
          if (i === controlled) return;
          const target = p.role === 'GK'
            ? { x: 52, y: Math.max(GOAL_TOP, Math.min(GOAL_BOTTOM, ball.y)) }
            : { x: p.home.x + (ball.x - W / 2) * 0.22, y: p.home.y + (ball.y - H / 2) * 0.18 };
          moveToward(p, target, 150, dt);
        });

        away.forEach((p, i) => {
          if (ball.owner === p) {
            moveToward(p, { x: 24, y: H / 2 + Math.sin(now / 500) * 55 }, 175, dt);
            if (p.x < 245 && Math.random() < dt * 0.9) {
              const dy = H / 2 + (Math.random() * 80 - 40) - p.y;
              const len = Math.hypot(p.x, dy) || 1;
              ball.owner = null;
              ball.vx = (-p.x / len) * 560;
              ball.vy = (dy / len) * 560;
            }
          } else if (p.role === 'GK') {
            moveToward(p, { x: W - 52, y: Math.max(GOAL_TOP, Math.min(GOAL_BOTTOM, ball.y)) }, 190, dt);
          } else if (i === away.indexOf(nearest(away.slice(1), ball) ?? away[1]!) && ball.owner?.team !== 'AWAY') {
            moveToward(p, ball, 178, dt);
          } else {
            moveToward(p, { x: p.home.x + (ball.x - W / 2) * 0.2, y: p.home.y + (ball.y - H / 2) * 0.16 }, 145, dt);
          }
        });

        [...home, ...away].forEach((p) => {
          p.x = Math.max(28, Math.min(W - 28, p.x));
          p.y = Math.max(28, Math.min(H - 28, p.y));
        });

        if (ball.owner) {
          const dir = ball.owner.team === 'HOME' ? 1 : -1;
          ball.x = ball.owner.x + dir * 22;
          ball.y = ball.owner.y + 8;
          ball.vx = 0; ball.vy = 0;
          const tackler = nearest(ball.owner.team === 'HOME' ? away.slice(1) : home.slice(1), ball.owner);
          if (tackler && Math.hypot(tackler.x - ball.owner.x, tackler.y - ball.owner.y) < 25 && Math.random() < dt * 1.4) {
            ball.owner = tackler;
            if (tackler.team === 'HOME') controlled = home.indexOf(tackler);
            setMessage(tackler.team === 'HOME' ? 'Ball won back!' : 'Possession lost.');
          }
        } else {
          ball.x += ball.vx * dt;
          ball.y += ball.vy * dt;
          ball.vx *= Math.pow(0.35, dt);
          ball.vy *= Math.pow(0.35, dt);
          if (ball.y < 30 || ball.y > H - 30) {
            ball.y = Math.max(30, Math.min(H - 30, ball.y));
            ball.vy *= -0.65;
          }
          const receiver = nearest([...home.slice(1), ...away.slice(1)], ball);
          if (receiver && Math.hypot(receiver.x - ball.x, receiver.y - ball.y) < 24 && Math.hypot(ball.vx, ball.vy) < 520) {
            ball.owner = receiver;
            if (receiver.team === 'HOME') controlled = home.indexOf(receiver);
          }
          const gk = ball.vx > 0 ? away[0] : home[0];
          if (gk && Math.hypot(gk.x - ball.x, gk.y - ball.y) < 30) {
            ball.owner = gk;
            setMessage('Saved by the keeper!');
            window.setTimeout(() => {
              if (ball.owner === gk) {
                ball.owner = null;
                ball.vx = gk.team === 'HOME' ? 430 : -430;
                ball.vy = Math.random() * 160 - 80;
              }
            }, 650);
          }
          if (ball.x > W - 18 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM) {
            homeScore += 1;
            setScore({ home: homeScore, away: awayScore });
            setMessage('GOAL! Harbour FC score.');
            resetKickoff('AWAY');
          } else if (ball.x < 18 && ball.y > GOAL_TOP && ball.y < GOAL_BOTTOM) {
            awayScore += 1;
            setScore({ home: homeScore, away: awayScore });
            setMessage('Goal conceded. Kick off again.');
            resetKickoff('HOME');
          } else if (ball.x < 24 || ball.x > W - 24) {
            ball.x = Math.max(30, Math.min(W - 30, ball.x));
            ball.vx *= -0.55;
          }
        }
      }
      draw();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const setTouch = (x: number, y: number) => { touchRef.current = { x, y }; };
  const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }));

  return (
    <section className="game-shell" aria-label="Striker 5 playable match">
      <div className="game-head">
        <div><small>{mode} · VS AI</small><h2>HARBOUR FC <span>{score.home}–{score.away}</span> ROYAL COMETS</h2></div>
        <div className="game-clock">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</div>
        <button className="ghost-btn" onClick={onExit}>EXIT MATCH</button>
      </div>
      <canvas ref={canvasRef} width={W} height={H} className="game-canvas" />
      <p className="game-message">{message}</p>
      <div className="game-controls">
        <div className="dpad">
          <button aria-label="Move up" onPointerDown={() => setTouch(0, -1)} onPointerUp={() => setTouch(0, 0)}>↑</button>
          <button aria-label="Move left" onPointerDown={() => setTouch(-1, 0)} onPointerUp={() => setTouch(0, 0)}>←</button>
          <button aria-label="Move down" onPointerDown={() => setTouch(0, 1)} onPointerUp={() => setTouch(0, 0)}>↓</button>
          <button aria-label="Move right" onPointerDown={() => setTouch(1, 0)} onPointerUp={() => setTouch(0, 0)}>→</button>
        </div>
        <div className="action-btns">
          <button onClick={() => press('q')}>SWITCH</button>
          <button onClick={() => press('x')}>PASS / TACKLE</button>
          <button className="shoot-btn" onClick={() => press(' ')}>SHOOT</button>
        </div>
      </div>
    </section>
  );
}
