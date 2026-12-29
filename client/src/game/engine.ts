// Neon Tokyo arena shooter engine — canvas 2D, twin-stick, 60fps.
// All rendering is procedural: rain-slick arena, neon signs, particles,
// tracers, screen shake, hit-stop and slow-mo. No image assets.

import { sound } from "./audio";

export interface HudState {
  hp: number;
  maxHp: number;
  score: number;
  wave: number;
  kills: number;
  comboMult: number;
  combo01: number;
  ammo: number;
  magSize: number;
  reloading01: number;
  dash01: number;
  enemiesLeft: number;
  shield01: number;
  overdrive01: number;
  boss01: number | null;
}

export interface RunStats {
  score: number;
  wave: number;
  kills: number;
  timeSec: number;
  bestCombo: number;
}

export interface UpgradeChoice {
  id: string;
  title: string;
  desc: string;
  icon: string;
  stacks: number;
}

export interface GameEvents {
  onHud: (h: HudState) => void;
  onWaveStart: (wave: number, boss: boolean) => void;
  onUpgrade: (choices: UpgradeChoice[], waveCleared: number) => void;
  onGameOver: (stats: RunStats) => void;
  onPauseChange: (paused: boolean) => void;
}

type EnemyKind = "chaser" | "shooter" | "stinger" | "tank" | "boss";
type PickupKind = "med" | "over" | "shield";
type Mode = "menu" | "playing" | "upgrade" | "paused" | "dying" | "over";

interface Bullet {
  x: number; y: number; vx: number; vy: number;
  r: number; dmg: number; pierce: number; life: number; friendly: boolean;
}
interface Enemy {
  kind: EnemyKind; x: number; y: number; vx: number; vy: number;
  r: number; hp: number; maxHp: number; speed: number; dmg: number; score: number;
  fireCd: number; state: number; stateT: number; flash: number; angle: number;
  born: number; seed: number; summoned66: boolean; summoned33: boolean;
  lungeX: number; lungeY: number;
}
interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; maxLife: number;
  size: number; color: string; drag: number; line: boolean;
}
interface FloatText { x: number; y: number; vy: number; life: number; text: string; color: string; size: number }
interface Pickup { kind: PickupKind; x: number; y: number; life: number; seed: number }
interface Portal { x: number; y: number; t: number; kind: EnemyKind }
interface Ring { x: number; y: number; r: number; vr: number; life: number; maxLife: number; color: string; width: number }
interface TrailGhost { x: number; y: number; angle: number; life: number }
interface RainDrop { x: number; y: number; len: number; speed: number }
interface Splash { x: number; y: number; r: number; life: number }
interface Stick { id: number; role: "move" | "aim"; ox: number; oy: number; x: number; y: number }

const PINK = "#ff2e88";
const CYAN = "#22d3ee";
const AMBER = "#ffb020";
const PURPLE = "#a855f7";
const RED = "#ff4444";

const ENEMY_STYLE: Record<EnemyKind, { color: string; core: string }> = {
  chaser: { color: PINK, core: "#ffd3e8" },
  shooter: { color: AMBER, core: "#fff0cf" },
  stinger: { color: "#ff6b35", core: "#ffe3d3" },
  tank: { color: PURPLE, core: "#ecd9ff" },
  boss: { color: RED, core: "#ffd9d9" },
};

interface UpgradeDef {
  id: string; title: string; desc: string; icon: string; max: number;
  apply: (g: NeonGame) => void;
}

const UPGRADES: UpgradeDef[] = [
  { id: "damage", title: "קליעים כבדים", desc: "+25% נזק לכל ירייה", icon: "damage", max: 8, apply: (g) => { g.stats.damage *= 1.25; } },
  { id: "rate", title: "הדק מהיר", desc: "+18% קצב אש", icon: "rate", max: 8, apply: (g) => { g.stats.fireRate *= 1.18; } },
  { id: "multi", title: "ירי מפוצל", desc: "+1 קליע בכל ירייה", icon: "multi", max: 4, apply: (g) => { g.stats.projectiles += 1; } },
  { id: "pierce", title: "חודר שריון", desc: "הקליעים חודרים אויב נוסף", icon: "pierce", max: 3, apply: (g) => { g.stats.pierce += 1; } },
  { id: "speed", title: "רגליים קלות", desc: "+12% מהירות תנועה", icon: "speed", max: 5, apply: (g) => { g.stats.moveSpeed *= 1.12; } },
  { id: "hp", title: "לב נוסף", desc: "+25 חיים מקסימליים וריפוי מלא", icon: "hp", max: 6, apply: (g) => { g.stats.maxHp += 25; g.hp = g.stats.maxHp; } },
  { id: "dash", title: "דאש ניאון", desc: "הדאש נטען 30% מהר יותר", icon: "dash", max: 4, apply: (g) => { g.stats.dashCdMax *= 0.7; } },
  { id: "mag", title: "מחסנית ענק", desc: "+12 קליעים וטעינה מהירה יותר", icon: "mag", max: 5, apply: (g) => { g.stats.magSize += 12; g.stats.reloadTime *= 0.85; g.ammo = g.stats.magSize; } },
  { id: "crit", title: "עין של צלף", desc: "+12% סיכוי לפגיעה קריטית ×3", icon: "crit", max: 5, apply: (g) => { g.stats.critChance += 0.12; } },
  { id: "heal", title: "ערכת חירום", desc: "ריפוי מיידי של 45 חיים", icon: "heal", max: 99, apply: (g) => { g.hp = Math.min(g.stats.maxHp, g.hp + 45); } },
];

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const dist2 = (ax: number, ay: number, bx: number, by: number) => {
  const dx = ax - bx; const dy = ay - by; return dx * dx + dy * dy;
};

export class NeonGame {
  stats = {
    damage: 16, fireRate: 7, projectiles: 1, pierce: 0, moveSpeed: 265,
    maxHp: 100, dashCdMax: 1.6, magSize: 24, reloadTime: 1.05,
    bulletSpeed: 920, critChance: 0.05,
  };
  hp = 100;
  ammo = 24;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private events: GameEvents;
  private raf = 0;
  private lastTs = 0;
  private ro: ResizeObserver | null = null;
  private destroyed = false;

  private w = 0;
  private h = 0;
  private dpr = 1;
  private bg: HTMLCanvasElement | null = null;
  private time = 0;

  mode: Mode = "menu";
  private px = 0; private py = 0; private pvx = 0; private pvy = 0;
  private aimAngle = -Math.PI / 2;
  private walkCycle = 0;
  private fireCd = 0;
  private reloadT = 0;
  private dashCd = 0;
  private dashT = 0;
  private dashDirX = 0; private dashDirY = 0;
  private invulnT = 0;
  private muzzleT = 0;
  private shieldT = 0;
  private overdriveT = 0;
  private hurtFlash = 0;

  private score = 0;
  private wave = 0;
  private kills = 0;
  private combo = 0;
  private comboT = 0;
  private bestCombo = 0;
  private runTime = 0;

  private bullets: Bullet[] = [];
  private enemies: Enemy[] = [];
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private pickups: Pickup[] = [];
  private portals: Portal[] = [];
  private rings: Ring[] = [];
  private ghosts: TrailGhost[] = [];
  private rain: RainDrop[] = [];
  private splashes: Splash[] = [];
  private spawnQueue: EnemyKind[] = [];
  private spawnT = 0;
  private upgradeCounts = new Map<string, number>();

  private trauma = 0;
  private hitStopT = 0;
  private dyingT = 0;
  private hudT = 0;
  private menuOrbs: { x: number; y: number; r: number; color: string; seed: number }[] = [];

  private keys = new Set<string>();
  private mouseX = 0; private mouseY = 0; private mouseDown = false; private mouseSeen = false;
  private sticks = new Map<number, Stick>();

  constructor(canvas: HTMLCanvasElement, events: GameEvents) {
    this.canvas = canvas;
    this.events = events;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.ctx = ctx;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    if (canvas.parentElement) this.ro.observe(canvas.parentElement);
    this.bindInput();
    this.resetPlayer();
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      if (this.destroyed) return;
      const rawDt = clamp((ts - this.lastTs) / 1000, 0, 0.05);
      this.lastTs = ts;
      this.frame(rawDt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    sound.stopMusic();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
  }

  // ---------- public control ----------

  startRun() {
    sound.unlock();
    this.stats = {
      damage: 16, fireRate: 7, projectiles: 1, pierce: 0, moveSpeed: 265,
      maxHp: 100, dashCdMax: 1.6, magSize: 24, reloadTime: 1.05,
      bulletSpeed: 920, critChance: 0.05,
    };
    this.hp = this.stats.maxHp;
    this.ammo = this.stats.magSize;
    this.score = 0; this.kills = 0; this.combo = 0; this.comboT = 0;
    this.bestCombo = 0; this.runTime = 0; this.wave = 0;
    this.bullets = []; this.enemies = []; this.pickups = []; this.portals = [];
    this.texts = []; this.rings = []; this.ghosts = [];
    this.upgradeCounts.clear();
    this.shieldT = 0; this.overdriveT = 0; this.reloadT = 0; this.dashCd = 0;
    this.trauma = 0; this.hurtFlash = 0;
    this.resetPlayer();
    this.mode = "playing";
    sound.startMusic();
    this.nextWave();
    this.emitHud();
  }

  toMenu() {
    this.mode = "menu";
    this.enemies = []; this.bullets = []; this.portals = []; this.pickups = [];
    this.resetPlayer();
    sound.stopMusic();
  }

  setPaused(p: boolean) {
    if (p && this.mode === "playing") {
      this.mode = "paused";
      sound.stopMusic();
      this.events.onPauseChange(true);
    } else if (!p && this.mode === "paused") {
      this.mode = "playing";
      sound.unlock();
      sound.startMusic();
      this.events.onPauseChange(false);
    }
  }

  applyUpgrade(id: string) {
    const def = UPGRADES.find((u) => u.id === id);
    if (def) {
      def.apply(this);
      this.upgradeCounts.set(id, (this.upgradeCounts.get(id) ?? 0) + 1);
    }
    sound.upgrade();
    this.mode = "playing";
    sound.startMusic();
    this.nextWave();
    this.emitHud();
  }

  dash() {
    if (this.mode !== "playing" || this.dashCd > 0) return;
    const move = this.moveVector();
    let dx = move.x; let dy = move.y;
    if (Math.hypot(dx, dy) < 0.1) {
      dx = Math.cos(this.aimAngle); dy = Math.sin(this.aimAngle);
    }
    const len = Math.hypot(dx, dy) || 1;
    this.dashDirX = dx / len; this.dashDirY = dy / len;
    this.dashT = 0.16;
    this.dashCd = this.stats.dashCdMax;
    this.invulnT = Math.max(this.invulnT, 0.28);
    sound.dash();
    this.burst(this.px, this.py, 10, CYAN, 160, 0.3, 2.2);
  }

  // ---------- setup ----------

  private resetPlayer() {
    this.px = this.w / 2;
    this.py = this.h / 2;
    this.pvx = 0; this.pvy = 0;
    this.invulnT = 0;
  }

  private resize() {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth ?? window.innerWidth;
    const h = parent?.clientHeight ?? window.innerHeight;
    if (w === this.w && h === this.h && this.bg) return;
    this.w = w; this.h = h;
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.px = clamp(this.px || w / 2, 30, w - 30);
    this.py = clamp(this.py || h / 2, 30, h - 30);
    this.buildBackground();
    const drops = Math.round(clamp((w * h) / 9000, 60, 170));
    this.rain = Array.from({ length: drops }, () => ({
      x: Math.random() * (w + 100), y: Math.random() * h,
      len: rand(10, 22), speed: rand(620, 980),
    }));
    this.menuOrbs = Array.from({ length: 7 }, (_, i) => ({
      x: Math.random() * w, y: Math.random() * h, r: rand(2.5, 5),
      color: [PINK, CYAN, AMBER, PURPLE][i % 4] ?? PINK, seed: Math.random() * 10,
    }));
  }

  private buildBackground() {
    const { w, h, dpr } = this;
    const bg = document.createElement("canvas");
    bg.width = Math.round(w * dpr);
    bg.height = Math.round(h * dpr);
    const c = bg.getContext("2d");
    if (!c) return;
    c.scale(dpr, dpr);

    const grad = c.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, Math.max(w, h) * 0.75);
    grad.addColorStop(0, "#141834");
    grad.addColorStop(0.55, "#0b0d22");
    grad.addColorStop(1, "#05060f");
    c.fillStyle = grad;
    c.fillRect(0, 0, w, h);

    // Asphalt speckle
    for (let i = 0; i < w * h / 2600; i++) {
      c.fillStyle = `rgba(180,200,255,${rand(0.015, 0.06)})`;
      c.fillRect(Math.random() * w, Math.random() * h, rand(1, 2.4), rand(1, 2.4));
    }

    // Street grid
    c.strokeStyle = "rgba(96,120,220,0.07)";
    c.lineWidth = 1;
    for (let x = 45; x < w; x += 90) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 45; y < h; y += 90) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }

    // Lane dashes through the middle
    c.fillStyle = "rgba(255,176,32,0.10)";
    for (let x = 10; x < w; x += 56) c.fillRect(x, h / 2 - 1.5, 30, 3);
    for (let y = 10; y < h; y += 56) c.fillRect(w / 2 - 1.5, y, 3, 30);

    // Crosswalks
    c.fillStyle = "rgba(230,240,255,0.045)";
    for (let i = 0; i < 7; i++) {
      c.fillRect(w * 0.08 + i * ((w * 0.84) / 7), h - 64, w * 0.055, 34);
      c.fillRect(w * 0.08 + i * ((w * 0.84) / 7), 30, w * 0.055, 34);
    }

    // Puddles with neon reflections
    const puddleColors = [PINK, CYAN, PURPLE, AMBER];
    for (let i = 0; i < 16; i++) {
      const x = Math.random() * w; const y = Math.random() * h;
      const rx = rand(36, 110); const ry = rx * rand(0.22, 0.38);
      const col = puddleColors[i % puddleColors.length] ?? PINK;
      const pg = c.createRadialGradient(x, y, 2, x, y, rx);
      pg.addColorStop(0, col + "2e");
      pg.addColorStop(0.7, col + "12");
      pg.addColorStop(1, col + "00");
      c.fillStyle = pg;
      c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
      // reflection streaks
      c.fillStyle = col + "30";
      for (let s = 0; s < 4; s++) {
        const sx = x + rand(-rx * 0.6, rx * 0.6);
        c.fillRect(sx, y - ry * 0.5, rand(1.5, 3), ry * rand(0.7, 1.3));
      }
    }

    // Neon signs along the edges
    const signs: { text: string; color: string; side: "l" | "r"; at: number }[] = [
      { text: "東京", color: PINK, side: "l", at: 0.16 },
      { text: "ネオン", color: CYAN, side: "l", at: 0.52 },
      { text: "バー", color: AMBER, side: "l", at: 0.84 },
      { text: "ラーメン", color: "#ff6b35", side: "r", at: 0.22 },
      { text: "電脳", color: PURPLE, side: "r", at: 0.58 },
      { text: "酒場", color: "#2ee6a8", side: "r", at: 0.86 },
    ];
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const s of signs) {
      const chars = [...s.text];
      const boxH = chars.length * 30 + 18;
      const x = s.side === "l" ? 26 : w - 26;
      const y = h * s.at;
      c.save();
      c.shadowColor = s.color;
      c.shadowBlur = 22;
      c.strokeStyle = s.color;
      c.globalAlpha = 0.75;
      c.lineWidth = 1.6;
      c.beginPath();
      c.roundRect(x - 19, y - boxH / 2, 38, boxH, 8);
      c.stroke();
      c.fillStyle = "rgba(5,6,16,0.72)";
      c.fill();
      c.fillStyle = s.color;
      c.font = "700 21px 'Hiragino Sans', 'Noto Sans JP', sans-serif";
      chars.forEach((ch, i) => {
        c.fillText(ch, x, y - boxH / 2 + 24 + i * 30);
      });
      c.restore();
    }

    // Arena border
    c.save();
    c.strokeStyle = "rgba(34,211,238,0.35)";
    c.lineWidth = 2;
    c.shadowColor = CYAN;
    c.shadowBlur = 12;
    c.beginPath();
    c.roundRect(10, 10, w - 20, h - 20, 18);
    c.stroke();
    c.restore();
    // Corner accents
    c.strokeStyle = PINK;
    c.lineWidth = 3;
    c.shadowColor = PINK;
    c.shadowBlur = 10;
    const corner = (x: number, y: number, dx: number, dy: number) => {
      c.beginPath();
      c.moveTo(x + dx * 34, y);
      c.lineTo(x, y);
      c.lineTo(x, y + dy * 34);
      c.stroke();
    };
    corner(10, 10, 1, 1); corner(w - 10, 10, -1, 1);
    corner(10, h - 10, 1, -1); corner(w - 10, h - 10, -1, -1);

    this.bg = bg;
  }

  // ---------- input ----------

  private onContextMenu = (e: Event) => e.preventDefault();
  private onBlur = () => { this.keys.clear(); this.mouseDown = false; };
  private onVisibility = () => {
    if (document.hidden && this.mode === "playing") this.setPaused(true);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(k);
    if (k === "shift" || k === " ") this.dash();
    if (k === "r") this.startReload();
    if (k === "escape" || k === "p") {
      if (this.mode === "playing") this.setPaused(true);
      else if (this.mode === "paused") this.setPaused(false);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); };

  private pointerPos(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown = (e: PointerEvent) => {
    sound.unlock();
    const p = this.pointerPos(e);
    if (e.pointerType === "touch") {
      const role = p.x < this.w / 2 ? "move" : "aim";
      // One stick per role; a second finger on the same side replaces nothing.
      for (const s of this.sticks.values()) if (s.role === role) return;
      this.sticks.set(e.pointerId, { id: e.pointerId, role, ox: p.x, oy: p.y, x: p.x, y: p.y });
      this.canvas.setPointerCapture(e.pointerId);
    } else {
      this.mouseSeen = true;
      this.mouseX = p.x; this.mouseY = p.y;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.dash();
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const p = this.pointerPos(e);
    if (e.pointerType === "touch") {
      const s = this.sticks.get(e.pointerId);
      if (s) { s.x = p.x; s.y = p.y; }
    } else {
      this.mouseSeen = true;
      this.mouseX = p.x; this.mouseY = p.y;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === "touch") this.sticks.delete(e.pointerId);
    else if (e.button === 0) this.mouseDown = false;
  };

  private bindInput() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerUp);
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.style.touchAction = "none";
  }

  private moveVector() {
    let x = 0; let y = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) x -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) x += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) y -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) y += 1;
    for (const s of this.sticks.values()) {
      if (s.role !== "move") continue;
      const dx = s.x - s.ox; const dy = s.y - s.oy;
      const len = Math.hypot(dx, dy);
      if (len > 8) {
        const mag = clamp(len / 52, 0, 1);
        x = (dx / len) * mag; y = (dy / len) * mag;
      }
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  }

  private aimStick() {
    for (const s of this.sticks.values()) {
      if (s.role !== "aim") continue;
      const dx = s.x - s.ox; const dy = s.y - s.oy;
      const len = Math.hypot(dx, dy);
      if (len > 14) return { angle: Math.atan2(dy, dx), firing: len > 26 };
      return { angle: null as number | null, firing: false };
    }
    return null;
  }

  // ---------- waves ----------

  private nextWave() {
    this.wave += 1;
    const w = this.wave;
    const boss = w % 5 === 0;
    const queue: EnemyKind[] = [];
    if (boss) {
      queue.push("boss");
      const adds = 4 + w;
      for (let i = 0; i < adds; i++) queue.push(i % 3 === 2 ? "shooter" : "chaser");
    } else {
      const total = Math.min(6 + w * 3, 46);
      for (let i = 0; i < total; i++) {
        const roll = Math.random();
        if (w >= 4 && roll < 0.07 + w * 0.004) queue.push("tank");
        else if (w >= 3 && roll < 0.24) queue.push("stinger");
        else if (w >= 2 && roll < 0.44) queue.push("shooter");
        else queue.push("chaser");
      }
    }
    // Shuffle but keep boss first.
    const head = boss ? queue.slice(0, 1) : [];
    const rest = boss ? queue.slice(1) : queue;
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const a = rest[i]; const b = rest[j];
      if (a && b) { rest[i] = b; rest[j] = a; }
    }
    this.spawnQueue = [...head, ...rest];
    this.spawnT = 0.4;
    sound.waveStart(boss);
    this.events.onWaveStart(w, boss);
  }

  private spawnPoint() {
    const m = 46;
    const side = Math.floor(Math.random() * 4);
    let x = this.w / 2; let y = this.h / 2;
    if (side === 0) { x = rand(m, this.w - m); y = m; }
    else if (side === 1) { x = rand(m, this.w - m); y = this.h - m; }
    else if (side === 2) { x = m; y = rand(m, this.h - m); }
    else { x = this.w - m; y = rand(m, this.h - m); }
    // Don't spawn on top of the player.
    if (dist2(x, y, this.px, this.py) < 190 * 190) {
      x = this.w - x; y = this.h - y;
    }
    return { x, y };
  }

  private makeEnemy(kind: EnemyKind, x: number, y: number): Enemy {
    const scale = 1 + (this.wave - 1) * 0.16;
    const speedScale = 1 + Math.min(0.45, (this.wave - 1) * 0.03);
    const base: Record<EnemyKind, Partial<Enemy>> = {
      chaser: { r: 15, hp: 30, speed: 138, dmg: 10, score: 50 },
      shooter: { r: 16, hp: 44, speed: 96, dmg: 9, score: 90 },
      stinger: { r: 13, hp: 26, speed: 168, dmg: 14, score: 80 },
      tank: { r: 34, hp: 300, speed: 52, dmg: 22, score: 300 },
      boss: { r: 52, hp: 1500, speed: 62, dmg: 26, score: 2500 },
    };
    const b = base[kind];
    const hp = Math.round((b.hp ?? 30) * (kind === "boss" ? 1 + (this.wave / 5 - 1) * 0.55 : scale));
    return {
      kind, x, y, vx: 0, vy: 0,
      r: b.r ?? 15, hp, maxHp: hp,
      speed: (b.speed ?? 120) * speedScale * rand(0.9, 1.1),
      dmg: b.dmg ?? 10, score: b.score ?? 50,
      fireCd: rand(1.2, 2.2), state: 0, stateT: 0, flash: 0,
      angle: 0, born: this.time, seed: Math.random() * 100,
      summoned66: false, summoned33: false, lungeX: 0, lungeY: 0,
    };
  }

  private updateSpawning(dt: number) {
    this.spawnT -= dt;
    const maxAlive = Math.min(12 + this.wave, 26);
    if (this.spawnQueue.length > 0 && this.spawnT <= 0 && this.enemies.length + this.portals.length < maxAlive) {
      const kind = this.spawnQueue.shift();
      if (kind) {
        const p = kind === "boss" ? { x: this.w / 2, y: 110 } : this.spawnPoint();
        this.portals.push({ x: p.x, y: p.y, t: kind === "boss" ? 1.1 : 0.55, kind });
      }
      this.spawnT = clamp(1.15 - this.wave * 0.07, 0.32, 1.15);
    }
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const portal = this.portals[i];
      if (!portal) continue;
      portal.t -= dt;
      if (Math.random() < 0.6) {
        this.particles.push({
          x: portal.x + rand(-24, 24), y: portal.y + rand(-24, 24),
          vx: rand(-30, 30), vy: rand(-70, -20), life: rand(0.25, 0.5), maxLife: 0.5,
          size: rand(1.4, 2.8), color: ENEMY_STYLE[portal.kind].color, drag: 2, line: false,
        });
      }
      if (portal.t <= 0) {
        this.enemies.push(this.makeEnemy(portal.kind, portal.x, portal.y));
        this.rings.push({ x: portal.x, y: portal.y, r: 6, vr: 190, life: 0.32, maxLife: 0.32, color: ENEMY_STYLE[portal.kind].color, width: 2.5 });
        this.portals.splice(i, 1);
      }
    }
  }

  // ---------- combat ----------

  private startReload() {
    if (this.mode !== "playing" || this.reloadT > 0 || this.ammo >= this.stats.magSize) return;
    this.reloadT = this.stats.reloadTime;
    sound.reload();
  }

  private shoot() {
    const n = this.stats.projectiles;
    const spreadStep = 0.085;
    for (let i = 0; i < n; i++) {
      const offset = (i - (n - 1) / 2) * spreadStep;
      const angle = this.aimAngle + offset + rand(-0.012, 0.012);
      const gx = this.px + Math.cos(this.aimAngle) * 24;
      const gy = this.py + Math.sin(this.aimAngle) * 24;
      this.bullets.push({
        x: gx, y: gy,
        vx: Math.cos(angle) * this.stats.bulletSpeed + this.pvx * 0.25,
        vy: Math.sin(angle) * this.stats.bulletSpeed + this.pvy * 0.25,
        r: 4, dmg: this.stats.damage, pierce: this.stats.pierce,
        life: 1.1, friendly: true,
      });
    }
    this.ammo -= 1;
    this.muzzleT = 0.05;
    this.trauma = Math.min(1, this.trauma + 0.045);
    // Recoil
    this.pvx -= Math.cos(this.aimAngle) * 26;
    this.pvy -= Math.sin(this.aimAngle) * 26;
    sound.shoot();
    if (this.ammo <= 0) this.startReload();
  }

  private burst(x: number, y: number, count: number, color: string, speed: number, life: number, size: number) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 520) return;
      const a = Math.random() * Math.PI * 2;
      const sp = rand(speed * 0.25, speed);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(life * 0.4, life), maxLife: life,
        size: rand(size * 0.5, size * 1.4), color, drag: 3.2, line: Math.random() < 0.55,
      });
    }
  }

  private addText(x: number, y: number, text: string, color: string, size = 15) {
    this.texts.push({ x: x + rand(-8, 8), y, vy: -56, life: 0.85, text, color, size });
    if (this.texts.length > 26) this.texts.shift();
  }

  private comboMult() {
    return clamp(1 + Math.floor(this.combo / 6), 1, 8);
  }

  private killEnemy(e: Enemy) {
    this.kills += 1;
    this.combo += 1;
    this.comboT = 3;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    const gained = e.score * this.comboMult();
    this.score += gained;
    const style = ENEMY_STYLE[e.kind];
    const big = e.kind === "tank" || e.kind === "boss";
    this.burst(e.x, e.y, big ? 70 : 24, style.color, big ? 420 : 300, big ? 0.9 : 0.55, big ? 4 : 3);
    this.burst(e.x, e.y, big ? 26 : 10, "#ffffff", 220, 0.35, 2.2);
    this.rings.push({ x: e.x, y: e.y, r: e.r * 0.5, vr: big ? 520 : 300, life: big ? 0.5 : 0.34, maxLife: big ? 0.5 : 0.34, color: style.color, width: big ? 5 : 3 });
    this.addText(e.x, e.y - e.r, `+${gained}`, this.comboMult() > 1 ? AMBER : "#e8f4ff", big ? 22 : 15);
    this.trauma = Math.min(1, this.trauma + (e.kind === "boss" ? 0.75 : big ? 0.42 : 0.14));
    if (big) this.hitStopT = Math.max(this.hitStopT, e.kind === "boss" ? 0.16 : 0.07);
    sound.explosion(big);

    if (e.kind === "tank") {
      for (let i = 0; i < 2; i++) {
        const c = this.makeEnemy("chaser", e.x + rand(-30, 30), e.y + rand(-30, 30));
        this.enemies.push(c);
      }
    }
    // Pickups
    const roll = Math.random();
    const medChance = this.hp < this.stats.maxHp * 0.55 ? 0.1 : 0.035;
    if (e.kind === "boss" || roll < medChance) {
      this.pickups.push({ kind: "med", x: e.x, y: e.y, life: 10, seed: Math.random() * 10 });
    } else if (roll < medChance + 0.045) {
      this.pickups.push({ kind: "over", x: e.x, y: e.y, life: 10, seed: Math.random() * 10 });
    } else if (roll < medChance + 0.085) {
      this.pickups.push({ kind: "shield", x: e.x, y: e.y, life: 10, seed: Math.random() * 10 });
    }
  }

  private damagePlayer(dmg: number) {
    if (this.invulnT > 0 || this.mode !== "playing") return;
    if (this.shieldT > 0) {
      this.shieldT = Math.max(0, this.shieldT - 2);
      this.invulnT = 0.45;
      this.rings.push({ x: this.px, y: this.py, r: 26, vr: 260, life: 0.3, maxLife: 0.3, color: CYAN, width: 3 });
      sound.hit();
      return;
    }
    this.hp -= dmg;
    this.invulnT = 0.65;
    this.hurtFlash = 1;
    this.trauma = Math.min(1, this.trauma + 0.5);
    this.combo = 0;
    this.comboT = 0;
    this.burst(this.px, this.py, 18, RED, 280, 0.5, 3);
    sound.hurt();
    if (this.hp <= 0) {
      this.hp = 0;
      this.mode = "dying";
      this.dyingT = 1.5;
      this.burst(this.px, this.py, 90, CYAN, 460, 1.1, 4);
      this.burst(this.px, this.py, 50, PINK, 340, 1, 3.4);
      this.rings.push({ x: this.px, y: this.py, r: 10, vr: 640, life: 0.7, maxLife: 0.7, color: CYAN, width: 6 });
      this.trauma = 1;
      sound.explosion(true);
      sound.stopMusic();
    }
    this.emitHud();
  }

  private waveCleared() {
    const bonus = 150 + this.wave * 50;
    this.score += bonus;
    this.hp = Math.min(this.stats.maxHp, this.hp + 8);
    const available = UPGRADES.filter(
      (u) => (this.upgradeCounts.get(u.id) ?? 0) < u.max && (u.id !== "heal" || this.hp < this.stats.maxHp * 0.8),
    );
    const choices: UpgradeChoice[] = [];
    const pool = [...available];
    while (choices.length < 3 && pool.length > 0) {
      const idx = Math.floor(Math.random() * pool.length);
      const def = pool.splice(idx, 1)[0];
      if (!def) break;
      choices.push({
        id: def.id, title: def.title, desc: def.desc, icon: def.icon,
        stacks: this.upgradeCounts.get(def.id) ?? 0,
      });
    }
    this.mode = "upgrade";
    sound.stopMusic();
    this.events.onUpgrade(choices, this.wave);
    this.emitHud();
  }

  // ---------- update ----------

  private frame(rawDt: number) {
    this.time += rawDt;
    let dt = rawDt;
    if (this.hitStopT > 0) {
      this.hitStopT -= rawDt;
      dt *= 0.08;
    }
    if (this.mode === "dying") dt *= 0.32;

    if (this.mode === "playing" || this.mode === "dying") {
      this.update(dt, rawDt);
    } else if (this.mode === "menu" || this.mode === "upgrade" || this.mode === "over") {
      this.updateAmbient(rawDt);
      this.updateParticles(rawDt);
    }
    this.render();

    this.hudT -= rawDt;
    if ((this.mode === "playing" || this.mode === "dying") && this.hudT <= 0) {
      this.hudT = 1 / 15;
      this.emitHud();
    }
  }

  private updateAmbient(dt: number) {
    this.updateRain(dt);
    for (const orb of this.menuOrbs) {
      orb.y -= dt * 14;
      orb.x += Math.sin(this.time * 0.7 + orb.seed) * dt * 22;
      if (orb.y < -10) { orb.y = this.h + 10; orb.x = Math.random() * this.w; }
    }
  }

  private updateRain(dt: number) {
    for (const d of this.rain) {
      d.y += d.speed * dt;
      d.x -= d.speed * 0.16 * dt;
      if (d.y > this.h + 24) {
        d.y = -24;
        d.x = Math.random() * (this.w + 120);
        if (Math.random() < 0.16 && this.splashes.length < 40) {
          this.splashes.push({ x: d.x, y: rand(this.h * 0.3, this.h - 16), r: 1, life: 0.4 });
        }
      }
    }
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const s = this.splashes[i];
      if (!s) continue;
      s.r += dt * 26;
      s.life -= dt;
      if (s.life <= 0) this.splashes.splice(i, 1);
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      const dragF = Math.exp(-p.drag * dt);
      p.vx *= dragF; p.vy *= dragF;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      if (!r) continue;
      r.r += r.vr * dt;
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      if (!t) continue;
      t.y += t.vy * dt;
      t.vy *= Math.exp(-2.4 * dt);
      t.life -= dt;
      if (t.life <= 0) this.texts.splice(i, 1);
    }
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      if (!g) continue;
      g.life -= dt;
      if (g.life <= 0) this.ghosts.splice(i, 1);
    }
  }

  private update(dt: number, rawDt: number) {
    this.updateRain(rawDt);
    this.updateParticles(dt);
    this.trauma = Math.max(0, this.trauma - rawDt * 1.7);
    this.hurtFlash = Math.max(0, this.hurtFlash - rawDt * 2.2);
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.shieldT = Math.max(0, this.shieldT - dt);
    this.overdriveT = Math.max(0, this.overdriveT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);

    if (this.mode === "dying") {
      this.dyingT -= rawDt;
      this.updateEnemies(dt, false);
      this.updateBullets(dt);
      if (this.dyingT <= 0) {
        this.mode = "over";
        sound.gameOver();
        this.events.onGameOver({
          score: this.score, wave: this.wave, kills: this.kills,
          timeSec: Math.round(this.runTime), bestCombo: this.bestCombo,
        });
      }
      return;
    }

    this.runTime += dt;
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }

    // Aim
    const stick = this.aimStick();
    let firing = false;
    if (stick) {
      if (stick.angle !== null) this.aimAngle = stick.angle;
      firing = stick.firing;
    } else if (this.mouseSeen) {
      this.aimAngle = Math.atan2(this.mouseY - this.py, this.mouseX - this.px);
      firing = this.mouseDown;
    }

    // Move
    const move = this.moveVector();
    if (this.dashT > 0) {
      this.dashT -= dt;
      this.pvx = this.dashDirX * 980;
      this.pvy = this.dashDirY * 980;
      this.ghosts.push({ x: this.px, y: this.py, angle: this.aimAngle, life: 0.3 });
    } else {
      const accel = 2400;
      this.pvx += move.x * accel * dt;
      this.pvy += move.y * accel * dt;
      const friction = Math.exp(-9 * dt);
      if (Math.abs(move.x) < 0.05) this.pvx *= friction;
      if (Math.abs(move.y) < 0.05) this.pvy *= friction;
      const speed = Math.hypot(this.pvx, this.pvy);
      const maxSpeed = this.stats.moveSpeed * Math.max(0.35, Math.hypot(move.x, move.y));
      if (speed > maxSpeed && Math.hypot(move.x, move.y) > 0.05) {
        const cap = Math.max(maxSpeed, speed - 1400 * dt);
        this.pvx = (this.pvx / speed) * cap;
        this.pvy = (this.pvy / speed) * cap;
      }
    }
    this.px = clamp(this.px + this.pvx * dt, 26, this.w - 26);
    this.py = clamp(this.py + this.pvy * dt, 26, this.h - 26);
    const moveSpeedNow = Math.hypot(this.pvx, this.pvy);
    if (moveSpeedNow > 30) this.walkCycle += dt * moveSpeedNow * 0.055;

    // Reload
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.ammo = this.stats.magSize;
        this.emitHud();
      }
    }

    // Fire
    this.fireCd -= dt;
    if (firing && this.fireCd <= 0 && this.reloadT <= 0) {
      if (this.ammo > 0) {
        this.shoot();
        const rate = this.stats.fireRate * (this.overdriveT > 0 ? 1.9 : 1);
        this.fireCd = 1 / rate;
      } else {
        this.startReload();
        this.fireCd = 0.25;
      }
    }

    this.updateSpawning(dt);
    this.updateEnemies(dt, true);
    this.updateBullets(dt);
    this.updatePickups(dt);

    if (this.spawnQueue.length === 0 && this.enemies.length === 0 && this.portals.length === 0 && this.mode === "playing") {
      this.waveCleared();
    }
  }

  private updatePickups(dt: number) {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) { this.pickups.splice(i, 1); continue; }
      const d2 = dist2(p.x, p.y, this.px, this.py);
      if (d2 < 110 * 110 && d2 > 1) {
        const d = Math.sqrt(d2);
        const pull = 340 * dt;
        p.x += ((this.px - p.x) / d) * pull;
        p.y += ((this.py - p.y) / d) * pull;
      }
      if (d2 < 34 * 34) {
        if (p.kind === "med") {
          this.hp = Math.min(this.stats.maxHp, this.hp + 30);
          this.addText(this.px, this.py - 30, "+30", "#2ee6a8", 17);
        } else if (p.kind === "over") {
          this.overdriveT = 8;
          this.addText(this.px, this.py - 30, "אוברדרייב!", AMBER, 17);
        } else {
          this.shieldT = 7;
          this.addText(this.px, this.py - 30, "מגן!", CYAN, 17);
        }
        this.burst(p.x, p.y, 16, p.kind === "med" ? "#2ee6a8" : p.kind === "over" ? AMBER : CYAN, 220, 0.45, 2.6);
        sound.pickup();
        this.pickups.splice(i, 1);
        this.emitHud();
      }
    }
  }

  private enemyShoot(e: Enemy, angle: number, speed: number) {
    this.bullets.push({
      x: e.x + Math.cos(angle) * (e.r + 4),
      y: e.y + Math.sin(angle) * (e.r + 4),
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      r: 6, dmg: e.dmg, pierce: 0, life: 4, friendly: false,
    });
    sound.enemyShoot();
  }

  private updateEnemies(dt: number, hostile: boolean) {
    for (const e of this.enemies) {
      e.flash = Math.max(0, e.flash - dt * 7);
      const dx = this.px - e.x;
      const dy = this.py - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d; const uy = dy / d;
      e.angle = Math.atan2(dy, dx);
      let desiredX = 0; let desiredY = 0;

      if (e.kind === "chaser") {
        const wob = Math.sin(this.time * 5 + e.seed) * 0.35;
        desiredX = (ux + -uy * wob) * e.speed;
        desiredY = (uy + ux * wob) * e.speed;
      } else if (e.kind === "shooter") {
        const want = 300;
        const radial = clamp((d - want) / 90, -1, 1);
        const strafeDir = Math.sin(e.seed) > 0 ? 1 : -1;
        desiredX = (ux * radial + -uy * strafeDir * 0.55) * e.speed;
        desiredY = (uy * radial + ux * strafeDir * 0.55) * e.speed;
        if (hostile) {
          e.fireCd -= dt;
          if (e.fireCd <= 0 && d < 560) {
            const lead = 0.35;
            const tx = this.px + this.pvx * lead;
            const ty = this.py + this.pvy * lead;
            this.enemyShoot(e, Math.atan2(ty - e.y, tx - e.x), 330);
            e.fireCd = rand(1.9, 2.6);
          }
        }
      } else if (e.kind === "stinger") {
        e.stateT -= dt;
        if (e.state === 0) {
          desiredX = ux * e.speed;
          desiredY = uy * e.speed;
          if (hostile && d < 260 && e.stateT <= 0) {
            e.state = 1; e.stateT = 0.45;
            e.lungeX = ux; e.lungeY = uy;
          }
        } else if (e.state === 1) {
          desiredX = ux * 26; desiredY = uy * 26;
          e.lungeX = ux; e.lungeY = uy;
          if (e.stateT <= 0) { e.state = 2; e.stateT = 0.34; }
        } else if (e.state === 2) {
          desiredX = e.lungeX * 720;
          desiredY = e.lungeY * 720;
          if (Math.random() < 0.8) {
            this.particles.push({
              x: e.x, y: e.y, vx: rand(-30, 30), vy: rand(-30, 30),
              life: 0.3, maxLife: 0.3, size: 2.6, color: ENEMY_STYLE.stinger.color, drag: 2, line: false,
            });
          }
          if (e.stateT <= 0) { e.state = 0; e.stateT = rand(0.7, 1.2); }
        }
      } else if (e.kind === "tank") {
        desiredX = ux * e.speed;
        desiredY = uy * e.speed;
      } else if (e.kind === "boss") {
        e.stateT -= dt;
        const hp01 = e.hp / e.maxHp;
        if (hostile && hp01 < 0.66 && !e.summoned66) {
          e.summoned66 = true;
          for (let i = 0; i < 4; i++) {
            const p = this.spawnPoint();
            this.portals.push({ x: p.x, y: p.y, t: 0.6, kind: "chaser" });
          }
          this.addText(e.x, e.y - e.r - 16, "הבוס מזמן חיזוקים!", RED, 17);
        }
        if (hostile && hp01 < 0.33 && !e.summoned33) {
          e.summoned33 = true;
          for (let i = 0; i < 3; i++) {
            const p = this.spawnPoint();
            this.portals.push({ x: p.x, y: p.y, t: 0.6, kind: i === 0 ? "shooter" : "stinger" });
          }
          this.addText(e.x, e.y - e.r - 16, "הבוס משתולל!", RED, 17);
        }
        if (e.state === 0) {
          desiredX = ux * e.speed;
          desiredY = uy * e.speed;
          e.fireCd -= dt;
          if (hostile && e.fireCd <= 0) {
            const n = hp01 < 0.4 ? 18 : 13;
            const baseA = Math.random() * Math.PI * 2;
            for (let i = 0; i < n; i++) {
              this.enemyShoot(e, baseA + (i / n) * Math.PI * 2, 235);
            }
            this.trauma = Math.min(1, this.trauma + 0.22);
            e.fireCd = hp01 < 0.4 ? 2.9 : 3.6;
          }
          if (hostile && e.stateT <= 0 && d > 200 && d < 520) {
            e.state = 1; e.stateT = 0.6;
          }
        } else if (e.state === 1) {
          desiredX = 0; desiredY = 0;
          e.lungeX = ux; e.lungeY = uy;
          if (e.stateT <= 0) { e.state = 2; e.stateT = 0.55; sound.dash(); }
        } else if (e.state === 2) {
          desiredX = e.lungeX * 560;
          desiredY = e.lungeY * 560;
          this.trauma = Math.min(1, this.trauma + dt * 0.7);
          if (e.stateT <= 0) { e.state = 0; e.stateT = rand(2.6, 3.6); }
        }
      }

      // Separation so enemies don't stack into one blob.
      for (const other of this.enemies) {
        if (other === e) continue;
        const sd2 = dist2(e.x, e.y, other.x, other.y);
        const minD = e.r + other.r + 4;
        if (sd2 < minD * minD && sd2 > 0.01) {
          const sd = Math.sqrt(sd2);
          const push = ((minD - sd) / minD) * 130;
          desiredX += ((e.x - other.x) / sd) * push;
          desiredY += ((e.y - other.y) / sd) * push;
        }
      }

      const blend = e.state === 2 && (e.kind === "stinger" || e.kind === "boss") ? 1 : 1 - Math.exp(-4.5 * dt);
      e.vx += (desiredX - e.vx) * blend;
      e.vy += (desiredY - e.vy) * blend;
      e.x = clamp(e.x + e.vx * dt, 22, this.w - 22);
      e.y = clamp(e.y + e.vy * dt, 22, this.h - 22);

      // Contact damage
      if (hostile && d < e.r + 17) {
        this.damagePlayer(e.dmg);
        e.vx -= ux * 260;
        e.vy -= uy * 260;
      }
    }
  }

  private updateBullets(dt: number) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      if (!b) continue;
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life <= 0 || b.x < 6 || b.x > this.w - 6 || b.y < 6 || b.y > this.h - 6) {
        if (b.friendly && b.life > 0) this.burst(b.x, b.y, 3, CYAN, 120, 0.22, 1.8);
        this.bullets.splice(i, 1);
        continue;
      }
      if (b.friendly) {
        let consumed = false;
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (!e) continue;
          const rr = e.r + b.r;
          if (dist2(b.x, b.y, e.x, e.y) < rr * rr) {
            const crit = Math.random() < this.stats.critChance;
            const dmg = b.dmg * (crit ? 3 : 1);
            e.hp -= dmg;
            e.flash = 1;
            const kb = e.kind === "tank" || e.kind === "boss" ? 14 : 120;
            const bl = Math.hypot(b.vx, b.vy) || 1;
            e.vx += (b.vx / bl) * kb;
            e.vy += (b.vy / bl) * kb;
            this.burst(b.x, b.y, crit ? 12 : 6, crit ? AMBER : ENEMY_STYLE[e.kind].color, 260, 0.32, 2.4);
            if (crit) this.addText(e.x, e.y - e.r - 6, "קריטי!", AMBER, 16);
            sound.hit();
            if (e.hp <= 0) {
              this.enemies.splice(j, 1);
              this.killEnemy(e);
            }
            if (b.pierce > 0) {
              b.pierce -= 1;
            } else {
              consumed = true;
            }
            break;
          }
        }
        if (consumed) this.bullets.splice(i, 1);
      } else if (this.mode === "playing") {
        const rr = 17 + b.r;
        if (dist2(b.x, b.y, this.px, this.py) < rr * rr) {
          this.damagePlayer(b.dmg);
          this.bullets.splice(i, 1);
        }
      }
    }
  }

  private emitHud() {
    const boss = this.enemies.find((e) => e.kind === "boss");
    this.events.onHud({
      hp: Math.ceil(this.hp),
      maxHp: this.stats.maxHp,
      score: this.score,
      wave: Math.max(1, this.wave),
      kills: this.kills,
      comboMult: this.comboMult(),
      combo01: clamp(this.comboT / 3, 0, 1),
      ammo: this.ammo,
      magSize: this.stats.magSize,
      reloading01: this.reloadT > 0 ? clamp(1 - this.reloadT / this.stats.reloadTime, 0, 1) : 0,
      dash01: this.dashCd <= 0 ? 1 : clamp(1 - this.dashCd / this.stats.dashCdMax, 0, 1),
      enemiesLeft: this.enemies.length + this.portals.length + this.spawnQueue.length,
      shield01: clamp(this.shieldT / 7, 0, 1),
      overdrive01: clamp(this.overdriveT / 8, 0, 1),
      boss01: boss ? clamp(boss.hp / boss.maxHp, 0, 1) : null,
    });
  }

  // ---------- render ----------

  private render() {
    const c = this.ctx;
    const { w, h } = this;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Screen shake + dash zoom punch
    const shake = this.trauma * this.trauma * 16;
    const sx = rand(-shake, shake);
    const sy = rand(-shake, shake);
    const zoom = this.dashT > 0 ? 1.025 : 1;
    c.translate(w / 2 + sx, h / 2 + sy);
    c.scale(zoom, zoom);
    c.rotate(rand(-1, 1) * this.trauma * this.trauma * 0.012);
    c.translate(-w / 2, -h / 2);

    if (this.bg) c.drawImage(this.bg, 0, 0, w, h);
    else { c.fillStyle = "#070812"; c.fillRect(0, 0, w, h); }

    this.drawSplashes(c);
    this.drawPortals(c);
    this.drawPickups(c);
    for (const g of this.ghosts) this.drawPlayerBody(c, g.x, g.y, g.angle, g.life / 0.3 * 0.4, true);
    for (const e of this.enemies) this.drawEnemy(c, e);
    if (this.mode !== "menu" && this.mode !== "over") this.drawPlayer(c);
    if (this.mode === "menu") this.drawMenuOrbs(c);
    this.drawBullets(c);
    this.drawParticles(c);
    this.drawRings(c);
    this.drawTexts(c);
    this.drawRain(c);
    this.drawSticks(c);

    // Vignette + hurt flash (screen space)
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const vg = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(2,2,10,0.55)");
    c.fillStyle = vg;
    c.fillRect(0, 0, w, h);

    const lowHp = this.mode === "playing" && this.hp > 0 && this.hp <= this.stats.maxHp * 0.3;
    const pulse = lowHp ? 0.16 + Math.sin(this.time * 6) * 0.07 : 0;
    const red = Math.max(this.hurtFlash * 0.34, pulse);
    if (red > 0.01) {
      const rg = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
      rg.addColorStop(0, "rgba(255,30,60,0)");
      rg.addColorStop(1, `rgba(255,30,60,${red})`);
      c.fillStyle = rg;
      c.fillRect(0, 0, w, h);
    }
  }

  private drawMenuOrbs(c: CanvasRenderingContext2D) {
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const orb of this.menuOrbs) {
      const flicker = 0.55 + Math.sin(this.time * 3 + orb.seed * 7) * 0.3;
      const g = c.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r * 7);
      g.addColorStop(0, orb.color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.globalAlpha = flicker * 0.5;
      c.fillStyle = g;
      c.beginPath(); c.arc(orb.x, orb.y, orb.r * 7, 0, Math.PI * 2); c.fill();
      c.globalAlpha = flicker;
      c.fillStyle = "#ffffff";
      c.beginPath(); c.arc(orb.x, orb.y, orb.r * 0.55, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  private drawSplashes(c: CanvasRenderingContext2D) {
    c.save();
    c.strokeStyle = "rgba(160,210,255,0.35)";
    c.lineWidth = 1;
    for (const s of this.splashes) {
      c.globalAlpha = clamp(s.life / 0.4, 0, 1) * 0.7;
      c.beginPath();
      c.ellipse(s.x, s.y, s.r, s.r * 0.36, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.restore();
  }

  private drawRain(c: CanvasRenderingContext2D) {
    c.save();
    c.strokeStyle = "rgba(165,205,255,0.28)";
    c.lineWidth = 1.1;
    c.beginPath();
    for (const d of this.rain) {
      c.moveTo(d.x, d.y);
      c.lineTo(d.x - d.len * 0.16, d.y + d.len);
    }
    c.stroke();
    c.restore();
  }

  private drawPortals(c: CanvasRenderingContext2D) {
    for (const p of this.portals) {
      const style = ENEMY_STYLE[p.kind];
      const total = p.kind === "boss" ? 1.1 : 0.55;
      const prog = 1 - clamp(p.t / total, 0, 1);
      c.save();
      c.translate(p.x, p.y);
      c.rotate(this.time * 4);
      c.strokeStyle = style.color;
      c.shadowColor = style.color;
      c.shadowBlur = 14;
      c.lineWidth = 2.5;
      c.globalAlpha = 0.35 + prog * 0.65;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.arc(0, 0, 30 - prog * 12, (i / 3) * Math.PI * 2, (i / 3) * Math.PI * 2 + 1.5);
        c.stroke();
      }
      c.globalAlpha = prog * 0.5;
      c.fillStyle = style.color;
      c.beginPath(); c.arc(0, 0, 8 + prog * 10, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }

  private drawPickups(c: CanvasRenderingContext2D) {
    for (const p of this.pickups) {
      if (p.life < 2.4 && Math.sin(this.time * 14) > 0.3) continue;
      const bob = Math.sin(this.time * 4 + p.seed) * 3;
      const color = p.kind === "med" ? "#2ee6a8" : p.kind === "over" ? AMBER : CYAN;
      c.save();
      c.translate(p.x, p.y + bob);
      c.shadowColor = color;
      c.shadowBlur = 16;
      c.fillStyle = "rgba(8,10,24,0.9)";
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath(); c.arc(0, 0, 14, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = color;
      if (p.kind === "med") {
        c.fillRect(-2.5, -8, 5, 16);
        c.fillRect(-8, -2.5, 16, 5);
      } else if (p.kind === "over") {
        c.beginPath();
        c.moveTo(2, -9); c.lineTo(-5, 1); c.lineTo(-0.5, 1); c.lineTo(-2, 9);
        c.lineTo(5, -1); c.lineTo(0.5, -1);
        c.closePath(); c.fill();
      } else {
        c.beginPath();
        c.moveTo(0, -9); c.lineTo(7, -5); c.lineTo(7, 2);
        c.quadraticCurveTo(7, 8, 0, 10);
        c.quadraticCurveTo(-7, 8, -7, 2);
        c.lineTo(-7, -5);
        c.closePath(); c.fill();
      }
      c.restore();
    }
  }

  private drawPlayer(c: CanvasRenderingContext2D) {
    // Shield bubble
    if (this.shieldT > 0) {
      c.save();
      c.strokeStyle = CYAN;
      c.shadowColor = CYAN;
      c.shadowBlur = 18;
      c.lineWidth = 2;
      c.globalAlpha = 0.55 + Math.sin(this.time * 7) * 0.2;
      c.beginPath(); c.arc(this.px, this.py, 30, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 0.1;
      c.fillStyle = CYAN;
      c.fill();
      c.restore();
    }
    const blink = this.invulnT > 0 && this.dashT <= 0 && Math.sin(this.time * 34) > 0.2;
    this.drawPlayerBody(c, this.px, this.py, this.aimAngle, blink ? 0.35 : 1, false);

    // Muzzle flash
    if (this.muzzleT > 0) {
      const gx = this.px + Math.cos(this.aimAngle) * 34;
      const gy = this.py + Math.sin(this.aimAngle) * 34;
      c.save();
      c.globalCompositeOperation = "lighter";
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, 26);
      g.addColorStop(0, "rgba(255,255,230,0.95)");
      g.addColorStop(0.35, "rgba(255,190,60,0.75)");
      g.addColorStop(1, "rgba(255,120,40,0)");
      c.fillStyle = g;
      c.beginPath(); c.arc(gx, gy, 26, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }

  private drawPlayerBody(c: CanvasRenderingContext2D, x: number, y: number, angle: number, alpha: number, ghost: boolean) {
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.scale(1.22, 1.22);

    if (!ghost) {
      // Ground shadow + neon under-glow
      c.fillStyle = "rgba(0,0,0,0.45)";
      c.beginPath(); c.ellipse(0, 12, 17, 7, 0, 0, Math.PI * 2); c.fill();
      c.save();
      c.globalCompositeOperation = "lighter";
      const g = c.createRadialGradient(0, 0, 2, 0, 0, 44);
      g.addColorStop(0, this.overdriveT > 0 ? "rgba(255,176,32,0.34)" : "rgba(34,211,238,0.26)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.beginPath(); c.arc(0, 0, 44, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    c.rotate(angle);

    // Feet (walk cycle)
    if (!ghost) {
      const step = Math.sin(this.walkCycle) * 6;
      c.fillStyle = "#1a2440";
      c.beginPath(); c.arc(-6, -9 + step * 0.4, 5, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(-6, 9 - step * 0.4, 5, 0, Math.PI * 2); c.fill();
    }

    // Gun
    c.fillStyle = ghost ? CYAN : "#141a2e";
    c.strokeStyle = ghost ? CYAN : "rgba(34,211,238,0.8)";
    c.lineWidth = 1.4;
    c.beginPath();
    c.roundRect(8, -3.4, 24, 6.8, 3);
    c.fill(); c.stroke();
    if (!ghost) {
      c.fillStyle = CYAN;
      c.fillRect(26, -1.4, 5, 2.8);
    }

    // Hooded body (blue hoodie, top-down)
    const bodyGrad = c.createRadialGradient(-4, -5, 3, 0, 0, 19);
    bodyGrad.addColorStop(0, ghost ? CYAN : "#3d639f");
    bodyGrad.addColorStop(1, ghost ? CYAN : "#1d3357");
    c.fillStyle = bodyGrad;
    c.beginPath(); c.ellipse(0, 0, 17, 15, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = ghost ? CYAN : "rgba(120,200,255,0.75)";
    c.lineWidth = 1.6;
    c.stroke();

    // Shoulders / arms toward gun
    if (!ghost) {
      c.fillStyle = "#2b4a7f";
      c.beginPath(); c.ellipse(9, -10, 8, 6, 0.5, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(9, 10, 8, 6, -0.5, 0, Math.PI * 2); c.fill();
      // Strap
      c.strokeStyle = PINK;
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(-10, -11); c.lineTo(8, 12); c.stroke();
      // Head inside hood
      c.fillStyle = "#e8b48f";
      c.beginPath(); c.arc(2, 0, 7.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#4a3520";
      c.beginPath(); c.arc(0.5, 0, 7.5, Math.PI * 0.55, Math.PI * 1.45); c.fill();
      // Hood rim
      c.strokeStyle = "#16283f";
      c.lineWidth = 3.4;
      c.beginPath(); c.arc(1, 0, 9.6, Math.PI * 0.45, Math.PI * 1.55); c.stroke();
    }
    c.restore();
  }

  private drawEnemy(c: CanvasRenderingContext2D, e: Enemy) {
    const style = ENEMY_STYLE[e.kind];
    const age = this.time - e.born;
    const scaleIn = clamp(age / 0.28, 0, 1);
    const pop = 1 + (1 - scaleIn) * 0.6;
    c.save();
    c.translate(e.x, e.y);
    c.scale(pop, pop);

    // Shadow + under-glow
    c.fillStyle = "rgba(0,0,0,0.45)";
    c.beginPath(); c.ellipse(0, e.r * 0.72, e.r * 0.95, e.r * 0.4, 0, 0, Math.PI * 2); c.fill();
    c.save();
    c.globalCompositeOperation = "lighter";
    const g = c.createRadialGradient(0, 0, 2, 0, 0, e.r * 2.3);
    g.addColorStop(0, style.color + "3d");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, e.r * 2.3, 0, Math.PI * 2); c.fill();
    c.restore();

    const telegraph =
      (e.kind === "stinger" && e.state === 1) ||
      (e.kind === "boss" && e.state === 1) ||
      (e.kind === "shooter" && e.fireCd < 0.42);
    const jitter = telegraph ? rand(-1.6, 1.6) : 0;
    c.translate(jitter, jitter);

    c.rotate(e.angle);
    c.shadowColor = style.color;
    c.shadowBlur = 16;
    c.fillStyle = "#12101f";
    c.strokeStyle = e.flash > 0.25 ? "#ffffff" : style.color;
    c.lineWidth = e.kind === "boss" ? 3.4 : 2.4;

    const poly = (sides: number, r: number, rot = 0) => {
      c.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = rot + (i / sides) * Math.PI * 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
      c.fill(); c.stroke();
    };

    if (e.kind === "chaser") {
      // Arrow drone
      c.beginPath();
      c.moveTo(e.r + 5, 0);
      c.lineTo(-e.r, -e.r * 0.85);
      c.lineTo(-e.r * 0.45, 0);
      c.lineTo(-e.r, e.r * 0.85);
      c.closePath();
      c.fill(); c.stroke();
    } else if (e.kind === "shooter") {
      poly(4, e.r + 3, Math.PI / 4);
      // Barrel
      c.fillStyle = "#12101f";
      c.beginPath(); c.roundRect(e.r * 0.4, -3, e.r + 4, 6, 3); c.fill(); c.stroke();
    } else if (e.kind === "stinger") {
      c.beginPath();
      c.moveTo(e.r + 9, 0);
      c.lineTo(-e.r, -e.r * 0.55);
      c.lineTo(-e.r * 0.6, 0);
      c.lineTo(-e.r, e.r * 0.55);
      c.closePath();
      c.fill(); c.stroke();
    } else if (e.kind === "tank") {
      poly(6, e.r, this.time * 0.35);
      poly(6, e.r * 0.68, -this.time * 0.5);
    } else {
      poly(8, e.r, this.time * 0.22);
      poly(6, e.r * 0.72, -this.time * 0.4);
      // Side cannons
      c.fillStyle = "#12101f";
      for (const side of [-1, 1]) {
        c.beginPath();
        c.roundRect(e.r * 0.3, side * e.r * 0.62 - 4, e.r * 0.85, 8, 3);
        c.fill(); c.stroke();
      }
    }

    // Glowing core
    const corePulse = 1 + Math.sin(this.time * 6 + e.seed) * 0.16 + (telegraph ? 0.55 : 0);
    c.shadowBlur = 20;
    c.fillStyle = e.flash > 0.25 ? "#ffffff" : style.core;
    c.beginPath(); c.arc(0, 0, e.r * 0.34 * corePulse, 0, Math.PI * 2); c.fill();
    c.fillStyle = style.color;
    c.beginPath(); c.arc(0, 0, e.r * 0.18 * corePulse, 0, Math.PI * 2); c.fill();

    // Hit flash wash
    if (e.flash > 0) {
      c.globalAlpha = e.flash * 0.55;
      c.fillStyle = "#ffffff";
      c.beginPath(); c.arc(0, 0, e.r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1;
    }
    c.restore();

    // HP bar for tough enemies
    if ((e.kind === "tank" || e.kind === "boss" || e.hp < e.maxHp) && e.kind !== "boss") {
      const wBar = Math.max(34, e.r * 1.7);
      const hp01 = clamp(e.hp / e.maxHp, 0, 1);
      c.save();
      c.fillStyle = "rgba(5,6,16,0.75)";
      c.beginPath(); c.roundRect(e.x - wBar / 2, e.y - e.r - 15, wBar, 5, 2.5); c.fill();
      c.fillStyle = style.color;
      if (hp01 > 0) {
        c.beginPath(); c.roundRect(e.x - wBar / 2, e.y - e.r - 15, wBar * hp01, 5, 2.5); c.fill();
      }
      c.restore();
    }

    // Telegraph line for lunges
    if ((e.kind === "stinger" || e.kind === "boss") && e.state === 1) {
      c.save();
      c.strokeStyle = style.color;
      c.globalAlpha = 0.4 + Math.sin(this.time * 26) * 0.22;
      c.lineWidth = e.kind === "boss" ? 4 : 2.4;
      c.setLineDash([9, 8]);
      c.beginPath();
      c.moveTo(e.x, e.y);
      const len = e.kind === "boss" ? 330 : 250;
      c.lineTo(e.x + e.lungeX * len, e.y + e.lungeY * len);
      c.stroke();
      c.restore();
    }
  }

  private drawBullets(c: CanvasRenderingContext2D) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (const b of this.bullets) {
      if (b.friendly) {
        const tx = b.x - b.vx * 0.028;
        const ty = b.y - b.vy * 0.028;
        c.strokeStyle = this.overdriveT > 0 ? "rgba(255,176,32,0.85)" : "rgba(34,211,238,0.85)";
        c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(b.x, b.y); c.stroke();
        c.strokeStyle = "rgba(255,255,255,0.95)";
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(b.x, b.y); c.stroke();
      } else {
        const pulse = 1 + Math.sin(this.time * 16 + b.x) * 0.2;
        const g = c.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * 2.6 * pulse);
        g.addColorStop(0, "rgba(255,240,240,0.95)");
        g.addColorStop(0.35, "rgba(255,46,136,0.8)");
        g.addColorStop(1, "rgba(255,46,136,0)");
        c.fillStyle = g;
        c.beginPath(); c.arc(b.x, b.y, b.r * 2.6 * pulse, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }

  private drawParticles(c: CanvasRenderingContext2D) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.lineCap = "round";
    for (const p of this.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      c.globalAlpha = a;
      if (p.line) {
        c.strokeStyle = p.color;
        c.lineWidth = p.size * 0.75;
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        c.stroke();
      } else {
        c.fillStyle = p.color;
        c.beginPath(); c.arc(p.x, p.y, p.size * a + 0.4, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }

  private drawRings(c: CanvasRenderingContext2D) {
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const r of this.rings) {
      const a = clamp(r.life / r.maxLife, 0, 1);
      c.globalAlpha = a * 0.85;
      c.strokeStyle = r.color;
      c.lineWidth = r.width * a + 0.6;
      c.beginPath(); c.arc(r.x, r.y, r.r, 0, Math.PI * 2); c.stroke();
    }
    c.restore();
  }

  private drawTexts(c: CanvasRenderingContext2D) {
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const t of this.texts) {
      const a = clamp(t.life / 0.85, 0, 1);
      c.globalAlpha = a;
      c.font = `800 ${t.size}px Rubik, sans-serif`;
      c.shadowColor = t.color;
      c.shadowBlur = 10;
      c.fillStyle = t.color;
      c.fillText(t.text, t.x, t.y);
    }
    c.restore();
  }

  private drawSticks(c: CanvasRenderingContext2D) {
    for (const s of this.sticks.values()) {
      const dx = s.x - s.ox;
      const dy = s.y - s.oy;
      const len = Math.hypot(dx, dy);
      const maxR = 52;
      const kx = s.ox + (len > maxR ? (dx / len) * maxR : dx);
      const ky = s.oy + (len > maxR ? (dy / len) * maxR : dy);
      const color = s.role === "move" ? CYAN : PINK;
      c.save();
      c.globalAlpha = 0.5;
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath(); c.arc(s.ox, s.oy, maxR, 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 0.75;
      c.fillStyle = color;
      c.shadowColor = color;
      c.shadowBlur = 14;
      c.beginPath(); c.arc(kx, ky, 22, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }
}
