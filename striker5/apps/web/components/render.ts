import type { MatchConfig } from './matchData';
import {
  GOAL_BOTTOM, GOAL_TOP, H, VIEW_H, VIEW_W, W, project,
  type Ball, type Player, type Vec,
} from './gameCore';

// Canvas rendering helpers for the Striker 5 stadium, players and ball.
// Pure drawing: all match state is passed in explicitly.

export type CrowdFan = { x: number; y: number; c: string; ph: number };

export const poly = (g: CanvasRenderingContext2D, pts: Vec[], fill: string) => {
  g.beginPath();
  pts.forEach((pt, i) => { if (i === 0) g.moveTo(pt.x, pt.y); else g.lineTo(pt.x, pt.y); });
  g.closePath();
  g.fillStyle = fill;
  g.fill();
};
export const pitchLine = (g: CanvasRenderingContext2D, pts: Vec[], width = 2, color = 'rgba(255,255,255,.8)') => {
  g.beginPath();
  pts.forEach((pt, i) => {
    const s = project(pt.x, pt.y);
    if (i === 0) g.moveTo(s.x, s.y); else g.lineTo(s.x, s.y);
  });
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
};
export const drawStadium = (g: CanvasRenderingContext2D, _now: number, crowdFrame: number | null, config: MatchConfig, crowd: CrowdFan[]) => {
  // Night sky
  const sky = g.createLinearGradient(0, 0, 0, 210);
  sky.addColorStop(0, '#050914');
  sky.addColorStop(0.7, '#0b1830');
  sky.addColorStop(1, '#123524');
  g.fillStyle = sky;
  g.fillRect(0, 0, VIEW_W, VIEW_H);

  // Floodlight glow
  for (const fx of [90, VIEW_W / 2, VIEW_W - 90]) {
    const glow = g.createRadialGradient(fx, 26, 4, fx, 26, 230);
    glow.addColorStop(0, 'rgba(255,255,230,.5)');
    glow.addColorStop(1, 'rgba(255,255,230,0)');
    g.fillStyle = glow;
    g.fillRect(fx - 230, 0, 460, 300);
    g.fillStyle = '#e8f6ff';
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      g.beginPath(); g.arc(fx - 21 + c * 14, 18 + r * 13, 4.4, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#1c2733';
    g.fillRect(fx - 2, 34, 4, 58);
  }

  // Stands: three tiers of crowd
  const wave = 1.7;
  for (let tier = 0; tier < 3; tier++) {
    const top = 66 + tier * 34;
    poly(g, [
      { x: 26 - tier * 8, y: top + 30 }, { x: VIEW_W - 26 + tier * 8, y: top + 30 },
      { x: VIEW_W - 52 + tier * 8, y: top }, { x: 52 - tier * 8, y: top },
    ], tier % 2 ? '#101d2e' : '#0c1626');
  }
  for (const fan of crowdFrame === null ? [] : crowd) {
    const fx = 44 + fan.x * (VIEW_W - 88);
    const fy = 72 + fan.y * 92 + Math.sin((crowdFrame ?? 0) * 1.7 + fan.ph) * wave;
    g.fillStyle = fan.c;
    g.globalAlpha = 0.55 + fan.y * 0.45;
    g.fillRect(fx, fy, 3.4, 4.6);
  }
  g.globalAlpha = 1;

  // Stand banner
  g.fillStyle = 'rgba(5,10,18,.72)';
  g.fillRect(VIEW_W / 2 - 215, 96, 430, 30);
  g.fillStyle = '#b8f34b';
  g.font = '900 21px "Barlow Condensed", Impact, sans-serif';
  g.textAlign = 'center';
  g.fillText(`${config.homeClub.name.toUpperCase()}  vs  ${config.awayClub.name.toUpperCase()}`, VIEW_W / 2, 118);

  // Far ad boards
  const boards = ['STRIKER 5', 'DEVOUR THE PITCH', config.homeClub.name.toUpperCase(), 'EGOIST ENERGY', config.awayClub.name.toUpperCase(), 'SEASON ZERO'];
  const bw = VIEW_W / boards.length;
  boards.forEach((text, i) => {
    g.fillStyle = i % 2 ? '#0d1f16' : '#12291b';
    g.fillRect(i * bw, 168, bw, 24);
    g.strokeStyle = 'rgba(184,243,75,.35)';
    g.strokeRect(i * bw + 0.5, 168.5, bw - 1, 23);
    g.fillStyle = i % 2 ? '#9fd66a' : '#e7f7d4';
    g.font = '800 13px "Barlow Condensed", Impact, sans-serif';
    g.fillText(text, i * bw + bw / 2, 184);
  });

  // Pitch with perspective mowing stripes
  for (let i = 0; i < 12; i++) {
    const x0 = (W / 12) * i;
    const x1 = (W / 12) * (i + 1);
    poly(g, [
      project(x0, 0), project(x1, 0), project(x1, H), project(x0, H),
    ], i % 2 ? '#17603c' : '#145434');
  }
  // Vignette depth shading
  const shade = g.createLinearGradient(0, 190, 0, VIEW_H);
  shade.addColorStop(0, 'rgba(0,0,0,.34)');
  shade.addColorStop(0.35, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.22)');
  g.fillStyle = shade;
  g.fillRect(0, 190, VIEW_W, VIEW_H - 190);

  // Pitch markings
  pitchLine(g, [{ x: 24, y: 24 }, { x: W - 24, y: 24 }, { x: W - 24, y: H - 24 }, { x: 24, y: H - 24 }, { x: 24, y: 24 }], 2.4);
  pitchLine(g, [{ x: W / 2, y: 24 }, { x: W / 2, y: H - 24 }]);
  const circle: Vec[] = [];
  for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.22) {
    circle.push({ x: W / 2 + Math.cos(a) * 74, y: H / 2 + Math.sin(a) * 74 });
  }
  pitchLine(g, circle);
  pitchLine(g, [{ x: 24, y: H / 2 - 122 }, { x: 134, y: H / 2 - 122 }, { x: 134, y: H / 2 + 122 }, { x: 24, y: H / 2 + 122 }]);
  pitchLine(g, [{ x: W - 24, y: H / 2 - 122 }, { x: W - 134, y: H / 2 - 122 }, { x: W - 134, y: H / 2 + 122 }, { x: W - 24, y: H / 2 + 122 }]);
  pitchLine(g, [{ x: 24, y: GOAL_TOP - 34 }, { x: 72, y: GOAL_TOP - 34 }, { x: 72, y: GOAL_BOTTOM + 34 }, { x: 24, y: GOAL_BOTTOM + 34 }]);
  pitchLine(g, [{ x: W - 24, y: GOAL_TOP - 34 }, { x: W - 72, y: GOAL_TOP - 34 }, { x: W - 72, y: GOAL_BOTTOM + 34 }, { x: W - 24, y: GOAL_BOTTOM + 34 }]);

  // 3D goals with nets
  for (const side of [0, 1] as const) {
    const gx = side === 0 ? 24 : W - 24;
    const depth = side === 0 ? -26 : 26;
    const t1 = project(gx, GOAL_TOP);
    const b1 = project(gx, GOAL_BOTTOM);
    const t2 = project(gx + depth, GOAL_TOP);
    const b2 = project(gx + depth, GOAL_BOTTOM);
    const lift = 34 * t1.s;
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.lineWidth = 1;
    for (let i = 0; i <= 5; i++) {
      const f = i / 5;
      g.beginPath();
      g.moveTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f - lift);
      g.lineTo(t2.x + (b2.x - t2.x) * f, t2.y + (b2.y - t2.y) * f - lift * 0.8);
      g.stroke();
      g.beginPath();
      g.moveTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f);
      g.lineTo(t1.x + (b1.x - t1.x) * f, t1.y + (b1.y - t1.y) * f - lift);
      g.stroke();
    }
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3.4;
    g.beginPath();
    g.moveTo(t1.x, t1.y); g.lineTo(t1.x, t1.y - lift);
    g.lineTo(b1.x, b1.y - lift); g.lineTo(b1.x, b1.y);
    g.stroke();
  }

  // Near ad board strip
  g.fillStyle = '#0a1710';
  g.fillRect(0, VIEW_H - 26, VIEW_W, 26);
  g.fillStyle = 'rgba(184,243,75,.85)';
  g.font = '800 14px "Barlow Condensed", Impact, sans-serif';
  g.fillText('STRIKER 5 · SEASON ZERO · DEVOUR THE PITCH · STRIKER 5 · SEASON ZERO', VIEW_W / 2, VIEW_H - 8);
};
export const drawPlayer = (g: CanvasRenderingContext2D, p: Player, isControlled: boolean, now: number, config: MatchConfig, ball: Ball, beastT: number) => {
  const club = p.team === 'HOME' ? config.homeClub : config.awayClub;
  const pos = project(p.rx, p.ry);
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
  g.beginPath();
  g.ellipse(pos.x, baseY + 3 * s, 17 * s, 5.4 * s, 0, 0, Math.PI * 2);
  g.fillStyle = 'rgba(0,0,0,.38)';
  g.fill();

  if (isControlled) {
    g.beginPath();
    g.ellipse(pos.x, baseY + 3 * s, 22 * s, 7.4 * s, 0, 0, Math.PI * 2);
    g.strokeStyle = '#b8f34b';
    g.lineWidth = 2.6;
    g.stroke();
    // direction arrow
    g.beginPath();
    g.moveTo(pos.x + face * 26 * s, baseY + 2 * s);
    g.lineTo(pos.x + face * 36 * s, baseY + 2 * s);
    g.lineTo(pos.x + face * 31 * s, baseY - 3.4 * s);
    g.closePath();
    g.fillStyle = '#b8f34b';
    g.fill();
  }
  if (ball.owner === p) {
    g.beginPath();
    g.ellipse(pos.x, baseY + 3 * s, 19 * s, 6.2 * s, 0, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,255,255,.65)';
    g.lineWidth = 1.6;
    g.stroke();
  }
  if (isControlled && beastT > 0) {
    const flicker = 1 + Math.sin(now / 60) * 0.14;
    const aura = g.createRadialGradient(pos.x, hipY, 6 * s, pos.x, hipY, 52 * s * flicker);
    aura.addColorStop(0, 'rgba(249,115,22,.5)');
    aura.addColorStop(0.6, 'rgba(239,68,68,.22)');
    aura.addColorStop(1, 'rgba(239,68,68,0)');
    g.fillStyle = aura;
    g.beginPath();
    g.arc(pos.x, hipY, 52 * s * flicker, 0, Math.PI * 2);
    g.fill();
  }

  g.save();
  g.translate(pos.x, hipY);
  if (diving) g.rotate(p.diveDir * 1.15 * Math.sin(Math.min(1, (0.55 - p.diveT) / 0.55) * Math.PI * 0.72));
  else if (p.animT > 0 && p.anim === 'ROULETTE') g.rotate((0.5 - p.animT) * Math.PI * 4 * face);
  else if (p.animT > 0 && p.anim === 'BICYCLE KICK') g.rotate(-(0.6 - p.animT) * Math.PI * 2.4);
  else if (p.animT > 0 && (p.anim === 'RAINBOW FLICK' || p.anim === 'HEADER' || p.anim === 'VOLLEY')) g.translate(0, -Math.sin((0.6 - p.animT) / 0.6 * Math.PI) * 16 * s);
  else if (tackling) g.rotate(face * 0.5);
  else if (running) g.rotate(face * 0.07);
  g.translate(-pos.x, -hipY);

  const leg = (phase: number, kick: boolean) => {
    const footX = pos.x + (kick ? face * 19 * s : Math.sin(phase) * 11 * s + face * 2 * s);
    const footY = kick ? baseY - 13 * s : baseY - Math.max(0, Math.cos(phase)) * (running ? 7 * s : 0);
    const kneeX = pos.x + (footX - pos.x) * 0.45 + face * 3.4 * s;
    const kneeY = (hipY + footY) / 2;
    g.strokeStyle = p.char.skin;
    g.lineWidth = 5.4 * s;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(pos.x, hipY);
    g.lineTo(kneeX, kneeY);
    g.lineTo(footX, footY);
    g.stroke();
    // sock + boot
    g.strokeStyle = club.primary;
    g.lineWidth = 5.6 * s;
    g.beginPath();
    g.moveTo(kneeX + (footX - kneeX) * 0.45, kneeY + (footY - kneeY) * 0.45);
    g.lineTo(footX, footY);
    g.stroke();
    g.fillStyle = '#111827';
    g.beginPath();
    g.ellipse(footX + face * 3.4 * s, footY, 5.6 * s, 3 * s, 0, 0, Math.PI * 2);
    g.fill();
  };
  leg(p.runPhase, p.kickT > 0);
  leg(p.runPhase + Math.PI, false);

  // Shorts
  g.fillStyle = club.secondary;
  g.beginPath();
  g.moveTo(pos.x - 10 * s, hipY - 7 * s);
  g.lineTo(pos.x + 10 * s, hipY - 7 * s);
  g.lineTo(pos.x + 8 * s, hipY + 7 * s);
  g.lineTo(pos.x - 8 * s, hipY + 7 * s);
  g.closePath();
  g.fill();

  // Arms
  const armSwing = p.celebrateT > 0 ? -30 * s : swing * 0.75;
  for (const sideSign of [-1, 1]) {
    const shX = pos.x + sideSign * 10.5 * s;
    const handX = shX + (p.celebrateT > 0 ? sideSign * 9 * s : -sideSign * armSwing * 0.55 + face * 2 * s);
    const handY = p.celebrateT > 0 ? shoulderY - 27 * s : hipY - 3 * s + Math.abs(armSwing) * 0.16;
    g.strokeStyle = club.primary;
    g.lineWidth = 6.4 * s;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(shX, shoulderY + 3 * s);
    g.lineTo(shX + (handX - shX) * 0.5, (shoulderY + handY) / 2);
    g.stroke();
    g.strokeStyle = p.char.skin;
    g.lineWidth = 4.8 * s;
    g.beginPath();
    g.moveTo(shX + (handX - shX) * 0.5, (shoulderY + handY) / 2);
    g.lineTo(handX, handY);
    g.stroke();
  }

  // Torso kit with stripe + number
  g.fillStyle = club.primary;
  g.beginPath();
  g.moveTo(pos.x - 11.5 * s, shoulderY);
  g.lineTo(pos.x + 11.5 * s, shoulderY);
  g.lineTo(pos.x + 9.5 * s, hipY - 5 * s);
  g.lineTo(pos.x - 9.5 * s, hipY - 5 * s);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,255,255,.88)';
  g.fillRect(pos.x - 2.1 * s, shoulderY, 4.2 * s, hipY - 5 * s - shoulderY);
  g.fillStyle = '#0b120c';
  g.font = `900 ${10.5 * s}px "Barlow Condensed", Impact, sans-serif`;
  g.textAlign = 'center';
  g.fillText(String(p.char.number), pos.x, shoulderY + 15 * s);

  // Head + anime hair
  g.beginPath();
  g.arc(pos.x + face * 1.6 * s, headY, headR, 0, Math.PI * 2);
  g.fillStyle = p.char.skin;
  g.fill();
  // eyes (determined striker stare)
  g.fillStyle = '#14100c';
  g.beginPath();
  g.arc(pos.x + face * 4.6 * s, headY + 0.6 * s, 1.35 * s, 0, Math.PI * 2);
  g.arc(pos.x + face * 0.4 * s, headY + 0.6 * s, 1.35 * s, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#14100c';
  g.lineWidth = 1.3 * s;
  g.beginPath();
  g.moveTo(pos.x + face * 2.6 * s, headY - 2.6 * s);
  g.lineTo(pos.x + face * 6 * s, headY - 1.7 * s);
  g.stroke();

  g.fillStyle = p.char.hair;
  const hx = pos.x + face * 1.6 * s;
  const hy = headY - headR * 0.42;
  const style = p.char.hairStyle;
  if (style === 'spiky' || style === 'mohawk') {
    const spikes = style === 'mohawk' ? 5 : 7;
    g.beginPath();
    for (let i = 0; i < spikes; i++) {
      const f = i / (spikes - 1);
      const bx = hx - headR + f * headR * 2;
      const tipY = hy - headR * (style === 'mohawk' ? 1.25 : 0.95) * (1 - Math.abs(f - 0.5));
      g.moveTo(bx - 3.4 * s, hy + 2.4 * s);
      g.lineTo(bx + (face * 3 * s), tipY);
      g.lineTo(bx + 3.4 * s, hy + 2.4 * s);
    }
    g.fill();
    g.beginPath();
    g.arc(hx, hy + 1.6 * s, headR * 0.96, Math.PI, Math.PI * 2);
    g.fill();
  } else if (style === 'long' || style === 'twin') {
    g.beginPath();
    g.arc(hx, hy + 1.4 * s, headR * 1.02, Math.PI * 0.95, Math.PI * 2.05);
    g.fill();
    const strands = style === 'twin' ? [-1, 1] : [-face];
    for (const sd of strands) {
      g.beginPath();
      g.moveTo(hx + sd * headR * 0.8, hy);
      g.quadraticCurveTo(
        hx + sd * headR * 1.5 - face * 4 * s, shoulderY + 8 * s,
        hx + sd * headR * 0.95 - face * 7 * s, hipY - 8 * s,
      );
      g.quadraticCurveTo(hx + sd * headR * 0.35, shoulderY + 6 * s, hx + sd * headR * 0.3, hy + 2 * s);
      g.closePath();
      g.fill();
    }
  } else if (style === 'bun') {
    g.beginPath();
    g.arc(hx, hy + 1.4 * s, headR * 0.98, Math.PI, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(hx - face * headR * 0.55, hy - headR * 0.85, headR * 0.44, 0, Math.PI * 2);
    g.fill();
  } else if (style === 'curly') {
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i / 6) * Math.PI;
      g.beginPath();
      g.arc(hx + Math.cos(a) * headR * 0.78, hy + 1.6 * s + Math.sin(a) * headR * 0.62, headR * 0.42, 0, Math.PI * 2);
      g.fill();
    }
  } else if (style === 'buzz') {
    g.beginPath();
    g.arc(hx, hy + 2.2 * s, headR * 0.97, Math.PI * 1.02, Math.PI * 1.98);
    g.fill();
    g.fillStyle = club.accent;
    g.fillRect(hx - headR, hy - 0.6 * s, headR * 2, 3 * s);
  } else { // swept
    g.beginPath();
    g.moveTo(hx - headR, hy + 3.4 * s);
    g.quadraticCurveTo(hx - headR * 0.4, hy - headR * 1.25, hx + face * headR * 1.35, hy - headR * 0.55);
    g.quadraticCurveTo(hx + face * headR * 0.5, hy + 1.6 * s, hx + headR * 0.8, hy + 3.4 * s);
    g.closePath();
    g.fill();
  }
  g.restore();

  // Name label for controlled / ball carrier
  if (isControlled || ball.owner === p) {
    g.font = `800 ${10.5 * s + 2}px "DM Sans", Arial, sans-serif`;
    g.textAlign = 'center';
    const label = p.char.name.toUpperCase();
    const tw = g.measureText(label).width + 12;
    g.fillStyle = 'rgba(4,10,8,.72)';
    g.fillRect(pos.x - tw / 2, headY - headR - 24 * s, tw, 15);
    g.fillStyle = isControlled ? '#b8f34b' : '#ffffff';
    g.fillText(label, pos.x, headY - headR - 13 * s);
  }
};
export const drawBall = (g: CanvasRenderingContext2D, ball: Ball) => {
  // trail
  ball.trail.forEach((t, i) => {
    const p = project(t.x, t.y);
    g.beginPath();
    g.arc(p.x, p.y - t.z * p.s * 0.55, (7 - i * 0.45) * p.s, 0, Math.PI * 2);
    g.fillStyle = `rgba(255,255,255,${0.2 - i * 0.015})`;
    g.fill();
  });
  const pos = project(ball.rx, ball.ry);
  const r = 9.5 * pos.s;
  // shadow shrinks as ball rises
  g.beginPath();
  g.ellipse(pos.x, pos.y + 3 * pos.s, r * (1 - Math.min(0.55, ball.rz / 240)), r * 0.36, 0, 0, Math.PI * 2);
  g.fillStyle = 'rgba(0,0,0,.4)';
  g.fill();
  const by = pos.y - ball.rz * pos.s * 0.55 - r * 0.55;
  const grad = g.createRadialGradient(pos.x - r * 0.35, by - r * 0.35, r * 0.2, pos.x, by, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#cbd5e1');
  g.beginPath();
  g.arc(pos.x, by, r, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = '#1f2937';
  g.lineWidth = 1.2;
  g.stroke();
  // pentagons rotating with spin
  g.fillStyle = '#111827';
  for (let i = 0; i < 5; i++) {
    const a = ball.spin + (i / 5) * Math.PI * 2;
    g.beginPath();
    g.arc(pos.x + Math.cos(a) * r * 0.58, by + Math.sin(a) * r * 0.58, r * 0.21, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(pos.x, by, r * 0.26, 0, Math.PI * 2);
  g.fill();
};
