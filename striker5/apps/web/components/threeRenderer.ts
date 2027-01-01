import * as THREE from 'three';
import { H, SIM_PER_M, W, clamp, type Ball, type Player } from './gameCore';
import type { CameraMode, Character, Club, MatchConfig, QualityMode } from './matchData';

// Stage 1 3D renderer: draws the existing simulation state with Three.js.
// Gameplay/physics/AI stay in GameCanvas; this module only renders.

export type RenderState = {
  home: Player[]; away: Player[]; ball: Ball; controlled: number;
  chargePower: number; celebrate: number; beastT: number; now: number;
  cameraMode: CameraMode;
  replayFrame: { ball: { x: number; y: number; z: number }; home: Array<{ x: number; y: number; face: 1 | -1 }>; away: Array<{ x: number; y: number; face: 1 | -1 }> } | null;
  confetti: Array<{ x: number; y: number; r: number; c: string }>;
};

// 44x25m futsal/5v5 arena: 1.9m players are proportionally large on it.
const SX = (x: number) => (x - W / 2) / SIM_PER_M;
const SZ = (y: number) => (y - H / 2) / SIM_PER_M;
const damp = (a: number, b: number, l: number, dt: number) => a + (b - a) * (1 - Math.exp(-l * dt));
const angleDamp = (a: number, b: number, l: number, dt: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-l * dt));
};

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.72): THREE.MeshStandardMaterial {
  const key = color + rough;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.04 }); matCache.set(key, m); }
  return m;
}
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------- player rig ----------------
type Rig = {
  root: THREE.Group; hips: THREE.Group; torso: THREE.Group; head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; foreL: THREE.Group; foreR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; shinL: THREE.Group; shinR: THREE.Group;
  ring: THREE.Mesh; label: THREE.Sprite; heading: number; phase: number; prevSpeed: number; settle: number;
  pose: Record<string, number>;
};

function jerseyTexture(club: Club, char: Character, gk: boolean): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = gk ? '#f97316' : club.primary; g.fillRect(0, 0, 256, 256);
    g.fillStyle = gk ? '#111827' : club.secondary;
    g.fillRect(0, 0, 34, 256); g.fillRect(222, 0, 34, 256); // side panels
    g.fillRect(0, 226, 256, 30);
    g.fillStyle = 'rgba(255,255,255,.92)';
    g.font = '900 92px Arial'; g.textAlign = 'center';
    g.fillText(String(char.number), 128, 138); // back number (u centre)
    g.font = '800 25px Arial'; g.fillText(club.short, 128, 52);
    g.fillStyle = club.accent; g.beginPath(); g.arc(196, 66, 17, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b1220'; g.font = '900 19px Arial'; g.fillText('S5', 196, 73);
  });
}

function buildPlayer(char: Character, club: Club, isGk: boolean): Rig {
  const skin = mat(char.skin, 0.62);
  const hairM = mat(char.hair, 0.86);
  const kit = new THREE.MeshStandardMaterial({ map: jerseyTexture(club, char, isGk), roughness: 0.66 });
  const shortsM = mat(isGk ? '#111827' : club.secondary, 0.8);
  const sockM = mat(isGk ? '#f97316' : club.primary, 0.8);
  const bootM = mat('#111827', 0.42);

  const root = new THREE.Group(); root.scale.setScalar(1.03); // ~1.95m tall
  const hips = new THREE.Group(); hips.position.y = 0.98; root.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.16, 4, 10), shortsM);
  pelvis.scale.set(0.82, 0.9, 1.25); pelvis.castShadow = true; hips.add(pelvis);

  const torso = new THREE.Group(); torso.position.y = 0.08; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.235, 0.34, 6, 14), kit);
  chest.position.y = 0.34; chest.scale.set(0.84, 1, 1.3); chest.castShadow = true; torso.add(chest);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 8, 18), mat(club.secondary));
  collar.position.y = 0.62; collar.rotation.x = Math.PI / 2; torso.add(collar);

  const head = new THREE.Group(); head.position.y = 0.82; torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.155, 20, 16), skin);
  skull.scale.set(0.94, 1.08, 0.9); skull.castShadow = true; head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), skin);
  jaw.position.set(0.035, -0.085, 0); jaw.scale.set(1, 0.8, 0.9); head.add(jaw);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 8), skin);
  nose.position.set(0.155, -0.015, 0); nose.rotation.z = -Math.PI / 2; head.add(nose);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), mat('#171717', 0.35));
    eye.position.set(0.138, 0.035, s * 0.055); head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.055), hairM);
    brow.position.set(0.145, 0.075, s * 0.055); brow.rotation.x = s * 0.25; head.add(brow);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), skin);
    ear.position.set(-0.01, 0, s * 0.14); ear.scale.set(0.6, 1, 0.45); head.add(ear);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI), mat('#8a4b3a', 0.6));
  mouth.position.set(0.132, -0.075, 0); mouth.rotation.set(0, Math.PI / 2, Math.PI); head.add(mouth);

  // hairstyles
  const hairCap = (sx: number, sy: number, sz: number, x: number, y: number) => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.163, 18, 12), hairM);
    h.scale.set(sx, sy, sz); h.position.set(x, y, 0); h.castShadow = true; head.add(h); return h;
  };
  switch (char.hairStyle) {
    case 'buzz': hairCap(0.96, 0.92, 0.92, -0.018, 0.045); break;
    case 'long': hairCap(1, 1.12, 0.96, -0.045, 0.04);
      { const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.34, 4, 10), hairM);
        back.position.set(-0.16, -0.2, 0); back.scale.z = 1.25; head.add(back); } break;
    case 'mohawk': hairCap(0.9, 0.8, 0.9, -0.02, 0.03);
      { const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.055), hairM);
        m.position.set(-0.01, 0.22, 0); m.rotation.z = -0.12; head.add(m); } break;
    case 'bun': hairCap(0.98, 1, 0.94, -0.03, 0.05);
      { const b = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), hairM);
        b.position.set(-0.15, 0.17, 0); head.add(b); } break;
    case 'twin': hairCap(0.98, 1.02, 0.96, -0.03, 0.05);
      for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.3, 4, 8), hairM);
        t.position.set(-0.05, -0.18, s * 0.19); t.rotation.x = s * 0.18; head.add(t); } break;
    case 'curly': for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2;
        const c = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), hairM);
        c.position.set(Math.cos(a) * 0.09 - 0.02, 0.13 + Math.sin(i * 2.3) * 0.035, Math.sin(a) * 0.1); head.add(c); } break;
    case 'swept': { const h = hairCap(1.02, 0.94, 0.96, -0.025, 0.065); h.rotation.z = 0.22; } break;
    default: hairCap(0.98, 0.96, 0.94, -0.025, 0.05); // spiky
      for (let i = 0; i < 6; i++) { const spike = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.17, 7), hairM);
        spike.position.set(-0.1 + i * 0.04, 0.22, (i % 3 - 1) * 0.07);
        spike.rotation.z = -0.35 + i * 0.12; head.add(spike); }
  }

  const makeArm = (side: number) => {
    const shoulder = new THREE.Group(); shoulder.position.set(0, 0.55, side * 0.33); torso.add(shoulder);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.13, 4, 10), kit);
    sleeve.position.y = -0.1; sleeve.castShadow = true; shoulder.add(sleeve);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.2, 4, 10), skin);
    upper.position.y = -0.27; upper.castShadow = true; shoulder.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -0.42; shoulder.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.2, 4, 10), skin);
    fore.position.y = -0.15; fore.castShadow = true; elbow.add(fore);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), isGk ? mat('#f8fafc', 0.55) : skin);
    hand.position.y = -0.34; hand.scale.set(1.15, 1.3, 0.75); elbow.add(hand);
    shoulder.rotation.x = side * 0.14;
    return { shoulder, elbow };
  };
  const aL = makeArm(1); const aR = makeArm(-1);

  const makeLeg = (side: number) => {
    const hip = new THREE.Group(); hip.position.set(0, -0.06, side * 0.13); hips.add(hip);
    const shortLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.14, 4, 10), shortsM);
    shortLeg.position.y = -0.14; shortLeg.castShadow = true; hip.add(shortLeg);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.22, 4, 10), skin);
    thigh.position.y = -0.32; thigh.castShadow = true; hip.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -0.5; hip.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.26, 4, 10), sockM);
    shin.position.y = -0.2; shin.castShadow = true; knee.add(shin);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.09, 0.11), bootM);
    boot.position.set(0.055, -0.42, 0); boot.castShadow = true; knee.add(boot);
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), bootM);
    toe.position.set(0.19, -0.435, 0); toe.scale.set(1.2, 0.75, 1); knee.add(toe);
    return { hip, knee };
  };
  const lL = makeLeg(1); const lR = makeLeg(-1);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.52, 36),
    new THREE.MeshBasicMaterial({ color: '#b8f34b', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false; root.add(ring);

  const labelTex = canvasTex(256, 56, (g) => {
    g.fillStyle = 'rgba(4,10,16,.72)';
    g.beginPath(); g.roundRect(18, 6, 220, 42, 12); g.fill();
    g.fillStyle = '#fff'; g.font = '800 25px Arial'; g.textAlign = 'center';
    g.fillText(char.name.toUpperCase(), 128, 36);
  });
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthWrite: false }));
  label.scale.set(1.65, 0.36, 1); label.position.y = 2.32; root.add(label);

  return {
    root, hips, torso, head, armL: aL.shoulder, armR: aR.shoulder, foreL: aL.elbow, foreR: aR.elbow,
    legL: lL.hip, legR: lR.hip, shinL: lL.knee, shinR: lR.knee, ring, label,
    heading: 0, phase: Math.random() * 6, prevSpeed: 0, settle: 0, pose: {},
  };
}

// ---------------- stadium ----------------
function grassTexture(): THREE.CanvasTexture {
  return canvasTex(1400, 900, (g) => {
    const pw = 1400; const ph = 900;
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#2e7d32' : '#35953c'; g.fillRect((pw / 16) * i, 0, pw / 16 + 1, ph); }
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = `rgba(${20 + Math.random() * 50},${110 + Math.random() * 70},30,${Math.random() * 0.16})`;
      g.fillRect(Math.random() * pw, Math.random() * ph, 2, 5);
    }
    // 44x25m pitch (sim inset 24) mapped inside a 52x33m grass plane
    const mx = (x: number) => (((x - W / 2) / SIM_PER_M + 26) / 52) * pw;
    const my = (y: number) => (((y - H / 2) / SIM_PER_M + 16.5) / 33) * ph;
    const x0 = mx(24); const x1 = mx(W - 24);
    const y0 = my(24); const y1 = my(H - 24);
    g.strokeStyle = 'rgba(255,255,255,.94)'; g.lineWidth = 4;
    g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    g.beginPath(); g.moveTo(mx(W / 2), y0); g.lineTo(mx(W / 2), y1); g.stroke();
    g.beginPath(); g.arc(mx(W / 2), my(H / 2), (66 / SIM_PER_M / 52) * pw, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(mx(W / 2), my(H / 2), 5, 0, Math.PI * 2); g.fill();
    for (const dir of [0, 1]) {
      const bx = dir ? mx(W - 24 - 120) : x0; const bw = mx(24 + 120) - x0;
      g.strokeRect(bx, my(H / 2 - 118), bw, my(H / 2 + 118) - my(H / 2 - 118));
      const sx = dir ? mx(W - 24 - 58) : x0; const sw = mx(24 + 58) - x0;
      g.strokeRect(sx, my(H / 2 - 76), sw, my(H / 2 + 76) - my(H / 2 - 76));
      g.beginPath(); g.arc(dir ? mx(W - 24 - 88) : mx(24 + 88), my(H / 2), 4.5, 0, Math.PI * 2); g.fill();
    }
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const) {
      g.beginPath(); g.arc(cx, cy, 16, 0, Math.PI * 2); g.stroke();
    }
  });
}

function boardTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const t = canvasTex(1024, 96, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 96);
    g.fillStyle = fg; g.font = '900 58px Arial'; g.textAlign = 'center';
    g.fillText(text, 512, 66);
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
  return t;
}

export class StrikerRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rigs: Rig[] = [];
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private trail: THREE.Line;
  private trailPos = new Float32Array(26 * 3);
  private arrow: THREE.Group;
  private crowdMat: THREE.ShaderMaterial;
  private rain: THREE.Points | null = null;
  private confettiMesh: THREE.InstancedMesh;
  private camPos = new THREE.Vector3(0, 12.2, 22.5);
  private camTarget = new THREE.Vector3(0, 0, 0);
  private lastNow = 0;
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private tmpV = new THREE.Vector3();
  private config: MatchConfig;
  private quality: QualityMode = 'BALANCED';
  private crowdPoints: THREE.Points | null = null;

  constructor(canvas: HTMLCanvasElement, config: MatchConfig) {
    this.config = config;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 260);
    this.camera.position.copy(this.camPos);

    const foggy = config.weather === 'FOG';
    this.scene.background = new THREE.Color(foggy ? '#9db4b8' : '#071426');
    this.scene.fog = new THREE.Fog(foggy ? '#aebfc2' : '#0a1a30', foggy ? 34 : 85, foggy ? 95 : 190);

    this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x1d4023, foggy ? 1.25 : 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.position.set(-20, 34, 18); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -34; sun.shadow.camera.right = 34;
    sun.shadow.camera.top = 26; sun.shadow.camera.bottom = -26;
    sun.shadow.camera.far = 95; sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    for (const [x, z] of [[-27, -20], [27, -20], [-27, 20], [27, 20]] as const) {
      const spot = new THREE.SpotLight(0xeaf4ff, 420, 110, 0.62, 0.55, 1.6);
      spot.position.set(x, 17, z); spot.target.position.set(0, 0, 0);
      this.scene.add(spot, spot.target);
    }

    this.buildStadium();
    this.crowdMat = this.buildCrowd();

    config.homeSquad.forEach((c, i) => { const r = buildPlayer(c, config.homeClub, i === 0); this.rigs.push(r); this.scene.add(r.root); });
    config.awaySquad.forEach((c, i) => { const r = buildPlayer(c, config.awayClub, i === 0); this.rigs.push(r); this.scene.add(r.root); });

    const ballTex = canvasTex(256, 128, (g) => {
      g.fillStyle = '#f8fafc'; g.fillRect(0, 0, 256, 128);
      g.fillStyle = '#111827';
      for (let i = 0; i < 12; i++) { const x = (i % 6) * 44 + (i > 5 ? 22 : 0); const y = i > 5 ? 84 : 26;
        g.beginPath(); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
          const px = x + Math.cos(a) * 15; const py = y + Math.sin(a) * 15;
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py); } g.closePath(); g.fill(); }
      g.fillStyle = '#b8f34b'; g.fillRect(0, 60, 256, 7);
    });
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 24, 18),
      new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.38 }),
    );
    this.ballMesh.castShadow = true; this.scene.add(this.ballMesh);
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.18, 20),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.34, depthWrite: false }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2; this.ballShadow.position.y = 0.02; this.scene.add(this.ballShadow);

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#d9f99d', transparent: true, opacity: 0.55 }));
    this.trail.frustumCulled = false; this.scene.add(this.trail);

    this.arrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8),
      new THREE.MeshBasicMaterial({ color: '#b8f34b', transparent: true, opacity: 0.9 }));
    shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.5; shaft.name = 'shaft';
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 12),
      new THREE.MeshBasicMaterial({ color: '#b8f34b', transparent: true, opacity: 0.95 }));
    tip.rotation.z = -Math.PI / 2; tip.name = 'tip';
    this.arrow.add(shaft, tip); this.arrow.visible = false; this.scene.add(this.arrow);

    this.confettiMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.16, 0.1),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      140,
    );
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false; this.scene.add(this.confettiMesh);

    if (config.weather === 'RAIN') this.buildRain();
    this.resize(canvas);
  }

  private buildStadium() {
    const pitch = new THREE.Mesh(
      new THREE.PlaneGeometry(52, 33),
      new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: this.config.weather === 'RAIN' ? 0.42 : 0.86 }),
    );
    pitch.rotation.x = -Math.PI / 2; pitch.receiveShadow = true; this.scene.add(pitch);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(120, 85), mat('#14532d', 1));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.05; this.scene.add(apron);

    // goals + nets: 4.2m wide x 2.15m high, on the sim goal lines (x=24/W-24)
    for (const dir of [-1, 1]) {
      const gx = dir * ((W / 2 - 24) / SIM_PER_M); const gw = 46 / SIM_PER_M; const gh = 2.15;
      const postM = mat('#f8fafc', 0.35);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, gh, 10), postM);
        post.position.set(gx, gh / 2, s * gw); post.castShadow = true; this.scene.add(post);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, gw * 2, 10), postM);
      bar.rotation.x = Math.PI / 2; bar.position.set(gx, gh, 0); this.scene.add(bar);
      const netPts: number[] = [];
      const depth = 1.5;
      for (let i = 0; i <= 16; i++) { const z = -gw + (i / 16) * gw * 2;
        netPts.push(gx + dir * depth, 0, z, gx + dir * depth, gh * 0.82, z); }
      for (let i = 0; i <= 7; i++) { const y = (i / 7) * gh * 0.82;
        netPts.push(gx + dir * depth, y, -gw, gx + dir * depth, y, gw); }
      for (const s of [-1, 1]) for (let i = 0; i <= 5; i++) { const t = i / 5;
        netPts.push(gx + dir * depth * t, 0, s * gw, gx + dir * depth * t, gh - t * gh * 0.18, s * gw); }
      const netGeo = new THREE.BufferGeometry();
      netGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(netPts), 3));
      this.scene.add(new THREE.LineSegments(netGeo,
        new THREE.LineBasicMaterial({ color: '#e5e7eb', transparent: true, opacity: 0.5 })));
    }

    // ad boards
    const boards: Array<[string, string, string]> = [
      ['STRIKER 5', '#0b1220', '#b8f34b'],
      [this.config.homeClub.name.toUpperCase(), this.config.homeClub.secondary, '#ffffff'],
      ['DEVOUR THE PITCH', '#101828', '#f8fafc'],
      [this.config.awayClub.name.toUpperCase(), this.config.awayClub.secondary, '#ffffff'],
    ];
    boards.forEach(([text, bg, fg], i) => {
      const tex = boardTexture(text, bg, fg);
      const m = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.34, roughness: 0.6 });
      const len = 52;
      for (const s of [-1, 1]) {
        if ((i % 2 === 0) !== (s < 0)) continue;
        const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.85, 0.18), m);
        b.position.set(0, 0.44, s * 15.4); if (s > 0) b.rotation.y = Math.PI;
        this.scene.add(b);
      }
      for (const s of [-1, 1]) {
        if ((i % 2 === 0) !== (s < 0)) continue;
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 32), m);
        b.position.set(s * 25.6, 0.44, 0);
        this.scene.add(b);
      }
    });

    // tiered stands (far side + ends tall, near side low so camera sees play)
    const standM = mat('#1b2a44', 0.95); const standM2 = mat('#24365a', 0.95);
    const tier = (w: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const t = new THREE.Mesh(new THREE.BoxGeometry(w, 1.3, d), m);
      t.position.set(x, y, z); this.scene.add(t);
    };
    for (let i = 0; i < 6; i++) {
      tier(78, 2.5, 0, 1.5 + i * 1.18, -18.6 - i * 2.35, i % 2 ? standM : standM2);    // far
      tier(2.5, 52, -29.2 - i * 2.35, 1.5 + i * 1.18, 0, i % 2 ? standM2 : standM);    // left end
      tier(2.5, 52, 29.2 + i * 2.35, 1.5 + i * 1.18, 0, i % 2 ? standM : standM2);     // right end
      if (i < 2) tier(78, 2.5, 0, 1.1 + i * 1.18, 18.6 + i * 2.35, standM);            // near (low)
    }
    // roof + fascia + big screen
    const roof = new THREE.Mesh(new THREE.BoxGeometry(82, 0.5, 17), mat('#0d1830', 0.9));
    roof.position.set(0, 11.4, -30); roof.rotation.x = 0.1; this.scene.add(roof);
    const screenTex = boardTexture('STRIKER 5', '#050b16', '#b8f34b');
    screenTex.repeat.x = 1;
    const screen = new THREE.Mesh(new THREE.BoxGeometry(17, 4.2, 0.4),
      new THREE.MeshStandardMaterial({ map: screenTex, emissive: '#ffffff', emissiveMap: screenTex, emissiveIntensity: 0.85 }));
    screen.position.set(0, 9.2, -36); this.scene.add(screen);

    // floodlight rigs
    const glowTex = canvasTex(128, 128, (g) => {
      const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,240,.95)'); grad.addColorStop(0.35, 'rgba(210,235,255,.45)');
      grad.addColorStop(1, 'rgba(210,235,255,0)'); g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    });
    for (const [x, z] of [[-27, -20], [27, -20], [-27, 20], [27, 20]] as const) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 15.5, 8), mat('#334155', 0.7));
      pole.position.set(x, 7.75, z); this.scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.9, 0.35),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: '#ffffff', emissiveIntensity: 2.4 }));
      head.position.set(x, 15.8, z); head.lookAt(0, 0, 0); this.scene.add(head);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, opacity: 0.85 }));
      glow.scale.set(9.5, 9.5, 1); glow.position.set(x, 15.8, z); this.scene.add(glow);
    }
  }

  private buildCrowd(): THREE.ShaderMaterial {
    const COUNT = 15000;
    const pos = new Float32Array(COUNT * 3);
    const col = new Float32Array(COUNT * 3);
    const phase = new Float32Array(COUNT);
    const palette = ['#f8fafc', this.config.homeClub.accent, this.config.awayClub.accent, '#fbbf24', '#38bdf8', '#f472b6', '#a3e635', '#e2e8f0']
      .map((c) => new THREE.Color(c));
    let seed = 1234567;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < COUNT; i++) {
      const side = rand();
      let x = 0; let y = 0; let z = 0;
      if (side < 0.52) { const t = Math.floor(rand() * 6); x = -37 + rand() * 74; y = 2.35 + t * 1.18; z = -18.6 - t * 2.35 + (rand() - 0.5) * 1.8; }
      else if (side < 0.76) { const t = Math.floor(rand() * 6); const s = side < 0.64 ? -1 : 1;
        x = s * (29.2 + t * 2.35) + (rand() - 0.5) * 1.8; y = 2.35 + t * 1.18; z = -24 + rand() * 48; }
      else { const t = Math.floor(rand() * 2); x = -37 + rand() * 74; y = 1.95 + t * 1.18; z = 18.6 + t * 2.35 + (rand() - 0.5) * 1.8; }
      pos.set([x, y, z], i * 3);
      const c = palette[Math.floor(rand() * palette.length)]!;
      const shade = 0.55 + rand() * 0.55;
      col.set([c.r * shade, c.g * shade, c.b * shade], i * 3);
      phase[i] = rand() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uExcite: { value: 0.25 }, uPixelRatio: { value: 1 } },
      vertexShader: `
        attribute float aPhase; attribute vec3 color;
        uniform float uTime; uniform float uExcite; uniform float uPixelRatio;
        varying vec3 vColor;
        void main(){
          vColor = color;
          vec3 p = position;
          float wave = sin(uTime * (2.2 + uExcite * 5.0) + aPhase + position.x * 0.14);
          p.y += max(0.0, wave) * (0.08 + uExcite * 0.5);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = (205.0 * uPixelRatio) / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main(){
          vec2 uv = gl_PointCoord - 0.5;
          if (dot(uv, uv) > 0.25) discard;
          gl_FragColor = vec4(vColor, 1.0);
        }`,
    });
    const points = new THREE.Points(geo, material);
    this.crowdPoints = points;
    points.frustumCulled = false;
    this.scene.add(points);
    return material;
  }

  private buildRain() {
    const N = 1600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) pos.set([(Math.random() - 0.5) * 72, Math.random() * 20, (Math.random() - 0.5) * 50], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.Points(geo, new THREE.PointsMaterial({
      color: '#bcd9ff', size: 0.14, transparent: true, opacity: 0.55, depthWrite: false,
    }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  setQuality(q: QualityMode) {
    this.quality = q;
    this.renderer.shadowMap.enabled = q !== 'PERFORMANCE';
    if (this.crowdPoints) this.crowdPoints.visible = q !== 'PERFORMANCE';
  }

  resize(canvas: HTMLCanvasElement) {
    const w = Math.max(320, canvas.clientWidth || window.innerWidth);
    const h = Math.max(240, canvas.clientHeight || window.innerHeight);
    const cap = this.quality === 'HIGH' ? 2 : this.quality === 'BALANCED' ? 1.75 : 1.15;
    const maxW = this.quality === 'HIGH' ? 2560 : this.quality === 'BALANCED' ? 1920 : 1280;
    const dpr = clamp(Math.min(window.devicePixelRatio || 1, cap, maxW / w), 0.75, cap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.crowdMat) this.crowdMat.uniforms.uPixelRatio!.value = dpr;
  }

  private posePlayer(rig: Rig, p: Player, dt: number, now: number, controlled: boolean, beast: boolean) {
    const speed = Math.hypot(p.vx, p.vy) / SIM_PER_M; // m/s
    const moving = speed > 0.35;
    const accel = dt > 0 ? (speed - rig.prevSpeed) / dt : 0;
    rig.prevSpeed = speed;
    // Stride length grows walk -> jog -> sprint; phase follows distance
    // travelled, so feet plant instead of skating at a fixed cadence.
    const strideLen = clamp(0.55 + speed * 0.24, 0.55, 2.15);
    if (moving) rig.phase += (speed * dt / strideLen) * Math.PI;
    if (p.shuffleT > 0) rig.phase += dt * 17; // quick adjustment steps
    const targetHeading = p.heading;
    const prevHeading = rig.heading;
    // Body rotation lags the sim heading a touch, more at sprint speed.
    rig.heading = angleDamp(rig.heading, targetHeading, speed > 6 ? 6.5 : 10, dt);
    const turnRate = dt > 0 ? (rig.heading - prevHeading) / dt : 0;

    const P = rig.pose;
    const set = (k: string, v: number, l = 13) => { P[k] = damp(P[k] ?? 0, v, l, dt); return P[k]!; };
    const runAmp = clamp(speed / 7.4, 0, 1);
    const walkAmp = clamp(speed / 2.2, 0, 1);
    const ph = rig.phase;
    // Shaped swing: planted leg sweeps back steadily, recovery leg folds.
    const swingShape = Math.sin(ph) + Math.sin(ph * 2) * 0.08;
    let legSwing = swingShape * (0.16 + walkAmp * 0.3 + runAmp * 0.62);
    let kneeBend = Math.max(0, -Math.cos(ph)) * (0.18 + runAmp * 1.15);
    let armSwing = Math.sin(ph) * (0.1 + walkAmp * 0.22 + runAmp * 0.62);
    let bob = Math.abs(Math.sin(ph)) * (0.018 + runAmp * 0.07);
    let lean = clamp(speed * 0.026 + accel * 0.018, -0.08, 0.34);
    let rootY = 0; let roll = clamp(-turnRate * 0.13, -0.38, 0.38); let pitch = 0; let spin = 0;
    let armRaise = 0; let crouch = runAmp * 0.035;
    if (p.shuffleT > 0) {
      const sh = clamp(p.shuffleT / 0.32, 0, 1);
      legSwing = Math.sin(ph) * 0.34 * sh; crouch += 0.09 * sh;
      roll += Math.sin(ph * 0.5) * 0.12 * sh; armSwing *= 0.45;
    }
    if (accel < -4.5 && speed < 3.2) rig.settle = 1; // braking into a stop
    rig.settle = Math.max(0, rig.settle - dt * 2.6);
    if (rig.settle > 0 && speed < 2.4) {
      crouch += Math.sin(rig.settle * Math.PI) * 0.1;
      legSwing += 0.24 * rig.settle; lean -= 0.1 * rig.settle;
    }

    if (!moving) { // idle / ready stance, weight shifting
      legSwing = 0.08 + Math.sin(now / 900 + rig.phase) * 0.035; kneeBend = 0.18;
      armSwing = Math.sin(now / 620 + rig.phase) * 0.07;
      bob = Math.sin(now / 540 + rig.phase) * 0.012; lean = 0.05; crouch += 0.025;
      if (p.role === 'GK') { crouch = 0.17; armRaise = 0.55; legSwing = 0.24; }
    }
    if (p.stumbleT > 0) {
      const st = clamp(p.stumbleT / 0.45, 0, 1);
      pitch += 0.42 * st; roll += Math.sin(now / 55) * 0.22 * st;
      armRaise = Math.max(armRaise, 1.15 * st); crouch += 0.12 * st;
      legSwing = Math.sin(ph * 1.7) * 0.55 * st;
    }
    if (p.kickT > 0) { const k = 1 - clamp(p.kickT,0,0.4) / 0.4; legSwing = Math.sin(k * Math.PI) * 1.5 - 0.4; kneeBend = (1 - k) * 1.1; lean += Math.sin(k*Math.PI)*0.16 - 0.05; armSwing = -0.8*Math.sin(k*Math.PI); }
    if (p.tackleT > 0) { const k = clamp(p.tackleT / 0.4, 0, 1); pitch = -0.95 * k; rootY = -0.52 * k; legSwing = 1.15 * k; armRaise = 0.7 * k; }
    if (p.diveT > 0) { const k = Math.sin(clamp(1 - p.diveT / 0.6, 0, 1) * Math.PI);
      roll += (p.diveDir >= 0 ? -1 : 1) * 1.35 * k; rootY = 0.55 * k; armRaise = 2.5 * k; legSwing = 0.5 * k; }
    if (p.skillT > 0 || p.animT > 0) {
      const a = p.anim;
      if (a.includes('ROULETTE') || a.includes('STEPOVER')) spin = (0.5 - Math.max(0, p.animT)) / 0.5 * Math.PI * 2;
      else if (a.includes('RAINBOW')) rootY = Math.sin(clamp(1 - p.animT / 0.6, 0, 1) * Math.PI) * 0.42;
      else if (a.includes('BICYCLE')) { pitch = -1.5; rootY = 0.6; legSwing = 1.7; }
      else if (a.includes('HEADER') || a.includes('VOLLEY')) { rootY = 0.34; pitch = 0.4; legSwing = 1.2; }
      else legSwing = 1.0;
    }
    if (p.celebrateT > 0) {
      rootY = Math.abs(Math.sin(now / 150 + rig.phase)) * 0.34;
      armRaise = 2.9; legSwing = Math.sin(now / 150 + rig.phase) * 0.4; lean = -0.08;
    }

    rig.root.position.set(SX(p.rx), set('rootY', rootY, 16), SZ(p.ry));
    rig.root.rotation.set(0, -rig.heading + spin, 0);
    rig.hips.position.y = 0.98 - set('crouch', crouch) + set('bob', bob, 18);
    rig.hips.rotation.z = set('pitch', pitch, 11);
    rig.hips.rotation.x = set('roll', roll, 11);
    rig.hips.rotation.y = set('hipYaw', clamp(turnRate * 0.16, -0.45, 0.45) + (p.shuffleT > 0 ? Math.sin(ph*0.5)*0.22 : 0), 10);
    rig.torso.rotation.z = -set('lean', lean, 10);
    rig.head.rotation.z = set('lean', lean, 10) * 0.55;
    rig.legL.rotation.z = set('legL', legSwing, 20);
    rig.legR.rotation.z = set('legR', -legSwing, 20);
    rig.shinL.rotation.z = -set('kneeL', Math.max(0.04, kneeBend), 20);
    rig.shinR.rotation.z = -set('kneeR', Math.max(0.04, Math.max(0, Math.cos(ph)) * (0.25 + runAmp * 1.05)), 20);
    const raise = set('armRaise', armRaise, 12);
    rig.armL.rotation.z = set('armL', -armSwing, 18) + raise;
    rig.armR.rotation.z = set('armR', armSwing, 18) + raise;
    rig.armL.rotation.x = 0.14 + raise * 0.32;
    rig.armR.rotation.x = -0.14 - raise * 0.32;
    rig.foreL.rotation.z = -0.55 - runAmp * 0.5 + raise * 0.4;
    rig.foreR.rotation.z = -0.55 - runAmp * 0.5 + raise * 0.4;
    rig.ring.visible = controlled;
    if (controlled) {
      const s = 1 + Math.sin(now / 180) * 0.09;
      rig.ring.scale.set(s, s, 1);
      (rig.ring.material as THREE.MeshBasicMaterial).color.set(beast ? '#f59e0b' : '#b8f34b');
    }
    rig.label.visible = controlled || p.celebrateT > 0;
  }

  render(state: RenderState) {
    const dt = this.lastNow ? clamp((state.now - this.lastNow) / 1000, 0.001, 0.05) : 0.016;
    this.lastNow = state.now;
    const frame = state.replayFrame;
    for (let i = 0; i < 10; i++) {
      const p = (i < 5 ? state.home[i] : state.away[i - 5])!; const rig = this.rigs[i]!;
      if (frame) {
        const src = i < 5 ? frame.home[i] : frame.away[i - 5];
        if (src) { const keepX = p.rx; const keepY = p.ry; p.rx = src.x; p.ry = src.y; 
          this.posePlayer(rig, p, dt, state.now, false, false); p.rx = keepX; p.ry = keepY; continue; }
      }
      this.posePlayer(rig, p, dt, state.now, i === state.controlled, state.beastT > 0);
    }

    const bx = frame ? frame.ball.x : state.ball.rx;
    const by = frame ? frame.ball.y : state.ball.ry;
    const bz = frame ? frame.ball.z : state.ball.rz;
    this.ballMesh.position.set(SX(bx), 0.17 + bz / SIM_PER_M, SZ(by));
    const bSpeed = Math.hypot(state.ball.vx, state.ball.vy);
    if (bSpeed > 4) {
      this.tmpV.set(state.ball.vy, 0, -state.ball.vx).normalize();
      this.ballMesh.rotateOnWorldAxis(this.tmpV, (bSpeed / SIM_PER_M) * dt / 0.17);
    }
    this.ballShadow.position.set(SX(bx), 0.02, SZ(by));
    const shScale = clamp(1 - bz / 150, 0.35, 1);
    this.ballShadow.scale.set(shScale, shScale, 1);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = 0.34 * shScale;

    const trail = state.ball.trail;
    for (let i = 0; i < 26; i++) {
      const t = trail[Math.min(i, Math.max(0, trail.length - 1))];
      this.trailPos.set(t ? [SX(t.x), 0.17 + t.z / SIM_PER_M, SZ(t.y)] : [SX(bx), 0.17 + bz / SIM_PER_M, SZ(by)], i * 3);
    }
    (this.trail.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.trail.visible = bSpeed > 300 && !frame;

    // charge arrow
    if (state.chargePower >= 0 && !frame) {
      const me = state.home[state.controlled]!;
      const len = 1.2 + state.chargePower * 3.4;
      this.arrow.visible = true;
      this.arrow.position.set(SX(me.rx) + 0.5, 0.35, SZ(me.ry));
      const shaft = this.arrow.getObjectByName('shaft') as THREE.Mesh;
      const tip = this.arrow.getObjectByName('tip') as THREE.Mesh;
      shaft.scale.y = len; shaft.position.x = len / 2;
      tip.position.x = len + 0.2;
      const col = state.chargePower > 0.92 ? '#f87171' : '#b8f34b';
      (shaft.material as THREE.MeshBasicMaterial).color.set(col);
      (tip.material as THREE.MeshBasicMaterial).color.set(col);
    } else this.arrow.visible = false;

    // confetti
    const n = Math.min(state.confetti.length, 140);
    for (let i = 0; i < 140; i++) {
      const c = state.confetti[i];
      if (c && i < n) {
        this.dummy.position.set((c.x - 480) / SIM_PER_M, clamp((640 - c.y) / 42, 0.2, 9), ((i * 37) % 34) - 17);
        this.dummy.rotation.set(c.r, c.r * 1.7, c.r * 0.6);
        this.dummy.scale.setScalar(1);
        this.confettiMesh.setColorAt(i, this.tmpColor.set(c.c));
      } else { this.dummy.position.set(0, -10, 0); this.dummy.scale.setScalar(0.001); }
      this.dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;

    if (this.rain) {
      const attr = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1]! -= dt * 17; arr[i]! -= dt * 3.5;
        if (arr[i + 1]! < 0) { arr[i + 1] = 20; arr[i] = (Math.random() - 0.5) * 72; }
      }
      attr.needsUpdate = true;
    }

    this.crowdMat.uniforms.uTime!.value = state.now / 1000;
    this.crowdMat.uniforms.uExcite!.value = damp(
      this.crowdMat.uniforms.uExcite!.value as number,
      state.celebrate > 0 ? 1 : state.beastT > 0 ? 0.65 : 0.25, 3.5, dt);

    // broadcast camera: follow ball, zoom in final third, cinematic on replay
    const wx = SX(bx);
    const finalThird = clamp((Math.abs(wx) - 10.5) / 10.5, 0, 1);
    // Narrow/portrait screens pull back so play stays readable; iPad
    // landscape (4:3) and desktop (16:9) stay at the close broadcast framing.
    const aspectFit = clamp(1.34 / Math.max(0.45, this.camera.aspect), 1, 2.15);
    const me = state.home[state.controlled]!;
    let desired: THREE.Vector3;
    let tx = wx * 0.76; let ty = 0; let tz = -2.2;
    if (frame) {
      desired = this.tmpV.set(wx * 0.85, 4.6 * aspectFit, 16.5 * aspectFit);
      tx = wx * 0.96; ty = 1.2; tz = SZ(by) * 0.7;
    } else if (state.cameraMode === 'CLOSE') {
      desired = this.tmpV.set(wx * 0.68, (8.4 - finalThird * 1.2) * aspectFit, (16.5 - finalThird * 2) * aspectFit);
      tx = wx * 0.82; tz = SZ(by) * 0.35 - 1.2;
    } else if (state.cameraMode === 'BEHIND') {
      // FC Mobile-style behind-player: sit behind/above the controlled
      // player, looking past them toward the ball and attacking goal.
      const hx = Math.cos(me.heading); const hz = Math.sin(me.heading);
      const px = SX(me.rx); const pz = SZ(me.ry);
      desired = this.tmpV.set(px - hx * 8.5, 5.6 * aspectFit, pz - hz * 8.5 + 3.2);
      tx = px + hx * 7 + (wx - px) * 0.25; ty = 1.1; tz = pz + hz * 7 + (SZ(by) - pz) * 0.25;
    } else {
      desired = this.tmpV.set(wx * 0.6, (12.2 - finalThird * 2.0) * aspectFit, (22.5 - finalThird * 3.0) * aspectFit);
    }
    const camLambda = state.cameraMode === 'BEHIND' && !frame ? 4.2 : 2.6;
    this.camPos.x = damp(this.camPos.x, desired.x, camLambda, dt);
    this.camPos.y = damp(this.camPos.y, desired.y, camLambda, dt);
    this.camPos.z = damp(this.camPos.z, desired.z, camLambda, dt);
    this.camera.position.copy(this.camPos);
    this.camTarget.x = damp(this.camTarget.x, tx, 3.4, dt);
    this.camTarget.y = damp(this.camTarget.y, ty, 3.4, dt);
    this.camTarget.z = damp(this.camTarget.z, tz, 3.4, dt);
    this.camera.lookAt(this.camTarget);

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const m = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(m)) m.forEach((x) => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); });
      else if (m) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
    });
    matCache.clear();
    this.renderer.dispose();
  }
}
