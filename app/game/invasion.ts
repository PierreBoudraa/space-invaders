import { audio } from "../engine/audio";
import { assetsReady, type Images } from "../engine/assets";
import { Loop, approach, chance, clamp, pick, rand, type Game, type GameHooks } from "../engine/core";
import { Fx } from "../engine/fx";
import { Input } from "../engine/input";
import { Stage } from "../engine/stage";
import { C, bone, groundShadow, hairball, heart, moonCoin, rr, sprite, star, text, tinted, toonRect } from "../engine/toon";

const W = 640;
const H = 800;
const GROUND = H - 56;
const PLAYER_H = 92;
const COLS = 8;
const ROWS = 5;
const CW = 62;
const CH = 56;

const ROW_TYPES = [
  { img: "cat-crown", pts: 40 },
  { img: "cat-monocle", pts: 30 },
  { img: "cat-glasses", pts: 20 },
  { img: "cat-beanie", pts: 20 },
  { img: "cat-bow", pts: 10 },
];
const SPRITES = ["hero-brutus", "hero-coco", "hero-aspirateur", "dog-dizzy", ...ROW_TYPES.map((r) => r.img), "cat-scar"];

type Cat = { col: number; row: number; alive: boolean; img: string; pts: number; hit: number };
type Shot = { x: number; y: number; vx: number; vy: number; kind: "bone" | "hairball" | "dust"; r: number; spin: number };
type Power = { x: number; y: number; kind: "double" | "rapid" | "shield" | "life" };
type Shield = { x: number; y: number; canvas: HTMLCanvasElement; mask: Uint8Array };

const SHIELD_W = 84;
const SHIELD_H = 56;
const MASK = 4; // résolution du masque de collision (px)

class InvasionGame implements Game {
  private stage: Stage;
  private input: Input;
  private loop: Loop;
  private fx = new Fx();
  private mode: "idle" | "play" | "dying" | "wave" | "over" = "idle";
  private modeT = 0;
  private t = 0;
  private px = W / 2;
  private pv = 0;
  private lean = 0;
  private cooldown = 0;
  private shots: Shot[] = [];
  private cats: Cat[] = [];
  private fx0 = 0; // position de la formation
  private fy0 = 0;
  private fdir = 1;
  private dropT = 0;
  private beat = 0;
  private beatT = 0;
  private shields: Shield[] = [];
  private powers: Power[] = [];
  private double = 0;
  private rapid = 0;
  private shield = false;
  private invuln = 0;
  private lives = 3;
  private score = 0;
  private wave = 1;
  private coco: { x: number; dir: number; hit: boolean } | null = null;
  private cocoT = 18;
  private boss: { x: number; y: number; vx: number; hp: number; max: number; atkT: number; suck: number; hurt: number } | null = null;
  private scaredImgs: Record<string, HTMLCanvasElement> = {};
  private stars: { x: number; y: number; s: number; p: number }[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private hooks: GameHooks,
    private img: Images,
  ) {
    this.stage = new Stage(canvas, W, H);
    this.input = new Input(this.stage);
    this.input.buttons = [];
    for (const r of ROW_TYPES) this.scaredImgs[r.img] = tinted(img[r.img], "#ffffff", 0.75);
    this.scaredImgs["hero-aspirateur"] = tinted(img["hero-aspirateur"], "#ffffff", 0.7);
    for (let i = 0; i < 70; i++) this.stars.push({ x: rand(0, W), y: rand(0, GROUND - 160), s: rand(1, 2.6), p: rand(0, 6) });
    this.loop = new Loop(
      (dt) => this.update(dt),
      () => this.render(),
    );
    this.setupWave();
    this.loop.start();
  }

  start() {
    this.score = 0;
    this.lives = 3;
    this.wave = 1;
    this.double = 0;
    this.rapid = 0;
    this.shield = false;
    this.px = W / 2;
    this.pv = 0;
    this.setupWave();
    this.mode = "wave";
    this.modeT = 0;
    this.input.reset();
    audio.play("bark");
  }

  idle() {
    this.wave = 1;
    this.setupWave();
    this.buildShields();
    this.mode = "idle";
    this.invuln = 0;
    audio.music(null);
  }

  setPaused(p: boolean) {
    this.loop.paused = p && this.mode !== "idle";
  }

  destroy() {
    this.loop.stop();
    this.input.destroy();
    this.stage.destroy();
  }

  // ---------- vagues ----------

  private isBossWave() {
    return this.wave % 5 === 0;
  }

  private setupWave() {
    this.shots = [];
    this.powers = [];
    this.coco = null;
    this.cocoT = rand(14, 24);
    this.boss = null;
    this.cats = [];
    this.fdir = 1;
    this.fx0 = (W - COLS * CW) / 2;
    this.fy0 = 120 + Math.min(4, (this.wave - 1) % 5) * 14;
    if (this.isBossWave()) {
      const hp = 50 + Math.floor(this.wave / 5) * 25;
      this.boss = { x: W / 2, y: 190, vx: 120, hp, max: hp, atkT: 2, suck: 0, hurt: 0 };
    } else {
      for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLS; col++) {
          const rt = ROW_TYPES[row];
          this.cats.push({ col, row, alive: true, img: rt.img, pts: rt.pts, hit: 0 });
        }
      }
    }
    if (this.wave === 1 || this.wave % 5 === 1) this.buildShields();
  }

  private buildShields() {
    this.shields = [];
    for (let i = 0; i < 4; i++) {
      const x = 70 + i * ((W - 140) / 3) - SHIELD_W / 2;
      const y = GROUND - 150;
      const c = document.createElement("canvas");
      c.width = SHIELD_W * 2;
      c.height = SHIELD_H * 2;
      const g = c.getContext("2d")!;
      g.scale(2, 2);
      // carton de déménagement
      toonRect(g, 3, 8, SHIELD_W - 6, SHIELD_H - 11, 6, "#c98b4c", 3);
      g.fillStyle = "#a96f36";
      g.fillRect(5, 10, SHIELD_W - 10, 10);
      toonRect(g, SHIELD_W / 2 - 7, 8, 14, SHIELD_H - 11, 2, "#e8c48a", 2);
      // rabats
      g.beginPath();
      g.moveTo(4, 9);
      g.lineTo(14, 2);
      g.lineTo(SHIELD_W / 2 - 2, 2);
      g.lineTo(SHIELD_W / 2 - 4, 9);
      g.closePath();
      g.fillStyle = "#d9a064";
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = C.ink;
      g.lineJoin = "round";
      g.stroke();
      g.beginPath();
      g.moveTo(SHIELD_W - 4, 9);
      g.lineTo(SHIELD_W - 14, 2);
      g.lineTo(SHIELD_W / 2 + 2, 2);
      g.lineTo(SHIELD_W / 2 + 4, 9);
      g.closePath();
      g.fill();
      g.stroke();
      // flèche « haut »
      g.fillStyle = "rgba(60,30,10,0.45)";
      g.beginPath();
      g.moveTo(18, 40);
      g.lineTo(24, 32);
      g.lineTo(30, 40);
      g.fill();
      g.fillRect(22, 40, 4, 8);
      const mw = Math.ceil(SHIELD_W / MASK);
      const mh = Math.ceil(SHIELD_H / MASK);
      const mask = new Uint8Array(mw * mh);
      const data = g.getImageData(0, 0, c.width, c.height).data;
      for (let my = 0; my < mh; my++) {
        for (let mx = 0; mx < mw; mx++) {
          const sx = Math.min(c.width - 1, Math.floor((mx + 0.5) * MASK * 2));
          const sy = Math.min(c.height - 1, Math.floor((my + 0.5) * MASK * 2));
          mask[my * mw + mx] = data[(sy * c.width + sx) * 4 + 3] > 100 ? 1 : 0;
        }
      }
      this.shields.push({ x, y, canvas: c, mask });
    }
  }

  /** Vrai si le point touche un carton ; creuse alors un trou. */
  private hitShield(x: number, y: number, radius: number): boolean {
    for (const s of this.shields) {
      const lx = x - s.x;
      const ly = y - s.y;
      if (lx < 0 || ly < 0 || lx >= SHIELD_W || ly >= SHIELD_H) continue;
      const mw = Math.ceil(SHIELD_W / MASK);
      const mx = Math.floor(lx / MASK);
      const my = Math.floor(ly / MASK);
      if (!s.mask[my * mw + mx]) continue;
      // trou
      const g = s.canvas.getContext("2d")!;
      g.save();
      g.globalCompositeOperation = "destination-out";
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2);
        const d = rand(0, radius * 0.6);
        g.moveTo((lx + Math.cos(a) * d) * 2, (ly + Math.sin(a) * d) * 2);
        g.arc((lx + Math.cos(a) * d) * 2, (ly + Math.sin(a) * d) * 2, rand(radius * 0.6, radius) * 2, 0, Math.PI * 2);
      }
      g.fill();
      g.restore();
      const mh = Math.ceil(SHIELD_H / MASK);
      for (let yy = 0; yy < mh; yy++) {
        for (let xx = 0; xx < mw; xx++) {
          if (Math.hypot((xx + 0.5) * MASK - lx, (yy + 0.5) * MASK - ly) < radius) s.mask[yy * mw + xx] = 0;
        }
      }
      this.fx.burst(x, y, 5, ["#c98b4c", "#e8c48a"], { speed: 120, size: 4, life: 0.4 });
      return true;
    }
    return false;
  }

  private catPos(c: Cat) {
    return { x: this.fx0 + c.col * CW + CW / 2, y: this.fy0 + c.row * CH + CH / 2 };
  }

  // ---------- logique ----------

  private fire() {
    const rate = this.rapid > 0 ? 0.12 : 0.3;
    if (this.cooldown > 0) return;
    const live = this.shots.filter((s) => s.kind === "bone").length;
    if (live >= (this.rapid > 0 ? 8 : 4)) return;
    this.cooldown = rate;
    const y = GROUND - PLAYER_H + 10;
    if (this.double > 0) {
      this.shots.push({ x: this.px - 14, y, vx: -60, vy: -720, kind: "bone", r: 9, spin: 0 });
      this.shots.push({ x: this.px + 14, y, vx: 60, vy: -720, kind: "bone", r: 9, spin: 0 });
    } else this.shots.push({ x: this.px, y, vx: 0, vy: -760, kind: "bone", r: 9, spin: 0 });
    this.lean = -0.12;
    if (this.mode === "play") audio.play("shoot", rand(0.9, 1.1));
  }

  private catFire(dt: number) {
    const alive = this.cats.filter((c) => c.alive);
    if (!alive.length) return;
    const rate = (0.6 + this.wave * 0.18) * dt * (this.mode === "idle" ? 0.5 : 1);
    if (!chance(rate)) return;
    // seuls les chats du bas de chaque colonne tirent ; on vise un peu Brutus
    const bottoms = new Map<number, Cat>();
    for (const c of alive) {
      const b = bottoms.get(c.col);
      if (!b || c.row > b.row) bottoms.set(c.col, c);
    }
    const list = [...bottoms.values()];
    list.sort((a, b) => Math.abs(this.catPos(a).x - this.px) - Math.abs(this.catPos(b).x - this.px));
    const shooter = chance(0.55) ? list[0] : pick(list);
    const p = this.catPos(shooter);
    this.shots.push({ x: p.x, y: p.y + 20, vx: 0, vy: 220 + this.wave * 12, kind: "hairball", r: 9, spin: 0 });
  }

  private hurtPlayer() {
    if (this.invuln > 0 || this.mode !== "play") return;
    if (this.shield) {
      this.shield = false;
      this.invuln = 1.2;
      audio.play("bump");
      this.fx.ring(this.px, GROUND - PLAYER_H / 2, "#7fe0ff", 60);
      return;
    }
    this.lives--;
    this.double = 0;
    this.rapid = 0;
    audio.play("hit");
    this.fx.shake(14);
    this.fx.flash("#ff4060", 0.4);
    this.fx.stars(this.px, GROUND - PLAYER_H / 2, 14);
    if (this.lives <= 0) {
      this.mode = "dying";
      this.modeT = 0;
      audio.play("lose");
    } else {
      this.invuln = 2.2;
      this.shots = this.shots.filter((s) => s.kind === "bone");
    }
  }

  private killCat(c: Cat) {
    c.alive = false;
    const p = this.catPos(c);
    const mult = this.mode === "play" ? 1 : 0;
    this.score += c.pts * mult;
    this.fx.burst(p.x, p.y, 12, [C.catPurple, C.catBelly, "#fff"], { speed: 240, size: 6 });
    this.fx.stars(p.x, p.y, 4);
    this.fx.text(p.x, p.y - 10, String(c.pts), "#fff", 20);
    if (this.mode === "play") {
      audio.play("meow", rand(1.1, 1.6));
      audio.play("stomp", 1.4);
    }
    if (chance(0.07) && this.mode === "play") {
      const kind = chance(0.12) ? "life" : pick(["double", "rapid", "shield"] as const);
      this.powers.push({ x: p.x, y: p.y, kind });
    }
  }

  private update(dt: number) {
    this.t += dt;
    this.modeT += dt;
    this.fx.update(dt);
    if (this.mode === "over") {
      this.input.endStep();
      return;
    }
    if (this.mode === "dying") {
      if (this.modeT > 1.8) {
        this.mode = "over";
        this.hooks.gameOver({ score: this.score, title: "Envahi !", detail: `Vague ${this.wave} atteinte` });
      }
      this.input.endStep();
      return;
    }
    if (this.mode === "wave") {
      if (this.modeT > 1.8) {
        this.mode = "play";
        this.modeT = 0;
      }
    }

    const playing = this.mode === "play" || this.mode === "wave";
    this.cooldown -= dt;
    this.double = Math.max(0, this.double - dt);
    this.rapid = Math.max(0, this.rapid - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.lean = approach(this.lean, 0, dt * 0.8);

    // --- Brutus ---
    let target = 0;
    const ptr = this.input.pointer();
    if (playing) {
      if (ptr) {
        const dx = ptr.x - this.px;
        target = clamp(dx * 9, -560, 560);
      } else {
        if (this.input.down("left")) target -= 460;
        if (this.input.down("right")) target += 460;
      }
      if (this.mode === "play" && (ptr || this.input.down("action") || this.input.down("fire") || this.input.down("up"))) this.fire();
    } else if (this.mode === "idle") {
      const alive = this.cats.filter((c) => c.alive);
      const aim = alive.length ? this.catPos(alive[Math.floor(this.t / 2) % alive.length]).x : W / 2 + Math.sin(this.t) * 150;
      target = clamp((aim - this.px) * 4, -300, 300);
      if (Math.abs(aim - this.px) < 30) this.fire();
    }
    // aspiration du boss
    if (this.boss && this.boss.suck > 0) target += clamp((this.boss.x - this.px) * 2.2, -260, 260);
    this.pv = approach(this.pv, target, 3200 * dt);
    this.px = clamp(this.px + this.pv * dt, 40, W - 40);

    // --- tirs ---
    for (const s of this.shots) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.spin += dt * (s.kind === "bone" ? 18 : 8);
    }
    const dead = new Set<Shot>();
    for (const s of this.shots) {
      if (s.y < -20 || s.y > H + 20 || s.x < -20 || s.x > W + 20) {
        dead.add(s);
        continue;
      }
      if (this.hitShield(s.x, s.y + (s.kind === "bone" ? -8 : 8), s.kind === "bone" ? 8 : 10)) {
        dead.add(s);
        continue;
      }
      if (s.kind === "bone") {
        for (const c of this.cats) {
          if (!c.alive) continue;
          const p = this.catPos(c);
          if (Math.abs(p.x - s.x) < 24 && Math.abs(p.y - s.y) < 26) {
            this.killCat(c);
            dead.add(s);
            break;
          }
        }
        if (this.coco && !this.coco.hit && Math.abs(this.coco.x - s.x) < 40 && Math.abs(70 - s.y) < 34) {
          this.coco.hit = true;
          const pts = pick([100, 150, 200, 300]);
          if (this.mode === "play") this.score += pts;
          this.fx.text(this.coco.x, 70, String(pts), C.goldLight, 30);
          this.fx.burst(this.coco.x, 70, 18, ["#e53935", "#ffc107", "#2f6fdb"], { speed: 260, size: 6 });
          audio.play("coin");
          dead.add(s);
        }
        if (this.boss && Math.abs(this.boss.x - s.x) < 60 && s.y > this.boss.y - 110 && s.y < this.boss.y + 80) {
          this.boss.hp--;
          this.boss.hurt = 0.1;
          this.fx.burst(s.x, s.y, 4, ["#9aa3ad", "#fff"], { speed: 140, size: 4, life: 0.3 });
          audio.play("bump");
          dead.add(s);
          if (this.boss.hp <= 0) this.killBoss();
        }
      } else {
        // projectiles ennemis
        if (Math.abs(s.x - this.px) < 26 && s.y > GROUND - PLAYER_H + 14 && s.y < GROUND) {
          dead.add(s);
          this.hurtPlayer();
        }
      }
    }
    // les os détruisent les boules de poils
    for (const a of this.shots) {
      if (a.kind !== "bone" || dead.has(a)) continue;
      for (const b of this.shots) {
        if (b.kind === "bone" || dead.has(b)) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 16) {
          dead.add(a);
          dead.add(b);
          this.fx.puff(a.x, a.y, 4, C.catBelly);
        }
      }
    }
    this.shots = this.shots.filter((s) => !dead.has(s));

    // --- formation de chats ---
    const alive = this.cats.filter((c) => c.alive);
    if (alive.length) {
      const ratio = alive.length / (ROWS * COLS);
      const speed = (26 + this.wave * 5) * (1 + (1 - ratio) * 3.2);
      this.fx0 += this.fdir * speed * dt;
      let minX = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const c of alive) {
        const p = this.catPos(c);
        minX = Math.min(minX, p.x - CW / 2);
        maxX = Math.max(maxX, p.x + CW / 2);
        maxY = Math.max(maxY, p.y + CH / 2);
      }
      if ((maxX > W - 12 && this.fdir > 0) || (minX < 12 && this.fdir < 0)) {
        this.fdir *= -1;
        this.dropT = 0.25;
      }
      if (this.dropT > 0) {
        this.dropT -= dt;
        this.fy0 += 70 * dt;
      }
      // pas de marche (son « tic-tac » qui accélère)
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT = clamp(0.9 * ratio + 0.12, 0.12, 0.9);
        this.beat++;
        if (this.mode === "play") audio.tone({ wave: "triangle", f0: [98, 87, 78, 73][this.beat % 4], dur: 0.12, vol: 0.35 });
      }
      // les chats écrasent les cartons qu'ils touchent
      for (const c of alive) {
        const p = this.catPos(c);
        if (p.y + CH / 2 > GROUND - 150) for (let k = -1; k <= 1; k++) this.hitShield(p.x + k * 16, p.y + 14, 14);
      }
      if (maxY > GROUND - PLAYER_H + 20) {
        if (this.mode === "play") {
          this.lives = 0;
          this.mode = "dying";
          this.modeT = 0;
          audio.play("lose");
          this.fx.shake(16);
        } else if (this.mode === "idle") this.setupWave();
      }
      if (this.mode !== "wave") this.catFire(dt);
    } else if (!this.boss && (this.mode === "play" || this.mode === "idle")) {
      // vague terminée
      if (this.mode === "play") {
        this.score += 100 * this.wave;
        audio.play("win");
      }
      this.wave = this.mode === "play" ? this.wave + 1 : 1;
      this.setupWave();
      if (this.mode === "play") {
        this.mode = "wave";
        this.modeT = 0;
      }
    }

    // --- boss : l'Aspirateur ---
    if (this.boss) this.updateBoss(dt);

    // --- Coco, bonus volant ---
    if (!this.boss) {
      this.cocoT -= dt;
      if (this.cocoT <= 0 && !this.coco && this.mode === "play") {
        const dir = chance(0.5) ? 1 : -1;
        this.coco = { x: dir > 0 ? -60 : W + 60, dir, hit: false };
        this.cocoT = rand(18, 28);
        audio.play("whoosh");
      }
    }
    if (this.coco) {
      this.coco.x += this.coco.dir * (this.coco.hit ? 0 : 150) * dt;
      if (this.coco.hit || this.coco.x < -80 || this.coco.x > W + 80) {
        if (this.coco.hit) this.coco = null;
        else if (this.coco.x < -80 || this.coco.x > W + 80) this.coco = null;
      }
    }

    // --- bonus qui tombent ---
    for (const p of this.powers) p.y += 140 * dt;
    this.powers = this.powers.filter((p) => {
      if (p.y > GROUND) return false;
      if (Math.abs(p.x - this.px) < 34 && p.y > GROUND - PLAYER_H) {
        audio.play("power");
        const label = { double: "Double os !", rapid: "Rafale !", shield: "Collier bouclier !", life: "Vie +1 !" }[p.kind];
        this.fx.text(this.px, GROUND - PLAYER_H - 20, label, "#7dff8a", 24);
        if (p.kind === "double") this.double = 10;
        if (p.kind === "rapid") this.rapid = 8;
        if (p.kind === "shield") this.shield = true;
        if (p.kind === "life") this.lives = Math.min(6, this.lives + 1);
        return false;
      }
      return true;
    });

    this.input.endStep();
  }

  private updateBoss(dt: number) {
    const b = this.boss!;
    b.hurt = Math.max(0, b.hurt - dt);
    const enraged = b.hp < b.max * 0.4;
    b.x += b.vx * (enraged ? 1.6 : 1) * dt * (b.suck > 0 ? 0.3 : 1);
    if (b.x < 110 || b.x > W - 110) {
      b.vx = -b.vx;
      b.x = clamp(b.x, 110, W - 110);
    }
    b.y = 190 + Math.sin(this.t * 1.5) * 16;
    b.suck = Math.max(0, b.suck - dt);
    if (this.mode === "wave") return;
    b.atkT -= dt;
    if (b.atkT <= 0) {
      if (chance(0.35) && b.suck <= 0) {
        b.suck = 2.4;
        b.atkT = 3.4;
        if (this.mode === "play") audio.play("vacuum");
      } else {
        const n = enraged ? 5 : 3;
        for (let i = 0; i < n; i++) {
          const a = Math.PI / 2 + (i - (n - 1) / 2) * 0.28;
          this.shots.push({ x: b.x, y: b.y + 70, vx: Math.cos(a) * 240, vy: Math.sin(a) * 240, kind: "dust", r: 11, spin: rand(0, 6) });
        }
        b.atkT = enraged ? 0.9 : 1.4;
        if (this.mode === "play") audio.play("whoosh");
      }
    }
  }

  private killBoss() {
    const b = this.boss!;
    if (this.mode === "play") this.score += 2000 + this.wave * 100;
    for (let i = 0; i < 6; i++) this.fx.burst(b.x + rand(-60, 60), b.y + rand(-60, 60), 14, ["#9aa3ad", "#4a4f58", C.vacuumRed, "#fff"], { speed: 320, size: 8 });
    this.fx.text(b.x, b.y, "KO !", C.goldLight, 54);
    this.fx.shake(22);
    this.fx.flash("#fff", 0.6);
    audio.play("explode");
    if (this.mode === "play") audio.play("win");
    this.boss = null;
  }

  // ---------- rendu ----------

  private drawBackground(ctx: CanvasRenderingContext2D) {
    const g = ctx.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, "#120a33");
    g.addColorStop(0.6, "#2f1a6b");
    g.addColorStop(1, "#5a2d8f");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    for (const s of this.stars) {
      ctx.globalAlpha = 0.4 + Math.sin(this.t * 2 + s.p) * 0.35;
      ctx.fillStyle = "#fff";
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    // lune en croissant (comme le médaillon de Duc Moustache)
    ctx.save();
    ctx.translate(W - 96, 150);
    ctx.fillStyle = "rgba(255,224,102,0.15)";
    ctx.beginPath();
    ctx.arc(0, 0, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, Math.PI * 2);
    ctx.arc(14, -8, 30, 0, Math.PI * 2, true);
    ctx.fillStyle = C.goldLight;
    ctx.fill("evenodd");
    ctx.restore();
    // toits au loin
    ctx.fillStyle = "#1f1048";
    ctx.beginPath();
    ctx.moveTo(0, GROUND - 70);
    const roofs = [0, 60, 90, 160, 200, 280, 320, 400, 430, 520, 560, 640];
    roofs.forEach((x, i) => ctx.lineTo(x, GROUND - (i % 2 ? 120 : 80) - (i % 3) * 14));
    ctx.lineTo(W, GROUND);
    ctx.lineTo(0, GROUND);
    ctx.closePath();
    ctx.fill();
    // fenêtres allumées
    ctx.fillStyle = "rgba(255,210,110,0.7)";
    for (let i = 0; i < 9; i++) ctx.fillRect(30 + i * 68, GROUND - 60 - (i % 3) * 12, 10, 14);
    // palissade
    for (let x = -10; x < W + 20; x += 34) {
      ctx.beginPath();
      ctx.moveTo(x, GROUND);
      ctx.lineTo(x, GROUND - 46);
      ctx.lineTo(x + 13, GROUND - 58);
      ctx.lineTo(x + 26, GROUND - 46);
      ctx.lineTo(x + 26, GROUND);
      ctx.closePath();
      ctx.fillStyle = "#3b2170";
      ctx.fill();
      ctx.strokeStyle = "#1a1040";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    // pelouse
    ctx.fillStyle = "#2f7a3a";
    ctx.fillRect(0, GROUND, W, H - GROUND);
    ctx.fillStyle = "#3f9a48";
    ctx.fillRect(0, GROUND, W, 10);
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, GROUND);
    ctx.lineTo(W, GROUND);
    ctx.stroke();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D) {
    if (this.mode === "dying" || this.mode === "over") {
      const k = Math.min(1, this.modeT / 1.2);
      sprite(ctx, this.img["dog-dizzy"], this.px, GROUND - 40 + k * 10, 70, { rot: Math.sin(this.modeT * 20) * 0.3 });
      return;
    }
    if (this.invuln > 0 && Math.floor(this.t * 14) % 2 === 0) return;
    const moving = Math.abs(this.pv) > 40;
    const step = moving ? Math.abs(Math.sin(this.t * 14)) : 0;
    groundShadow(ctx, this.px, GROUND + 2, 70, 0.35);
    sprite(ctx, this.img["hero-brutus"], this.px, GROUND + 2 - step * 5, PLAYER_H, {
      ay: 1,
      rot: clamp(this.pv / 3000, -0.15, 0.15) + this.lean,
      sy: 1 - step * 0.04,
      flip: this.pv > 40,
    });
    if (this.shield) {
      ctx.save();
      ctx.globalAlpha = 0.35 + Math.sin(this.t * 6) * 0.1;
      ctx.strokeStyle = "#7fe0ff";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(this.px, GROUND - PLAYER_H / 2, 52, PLAYER_H / 2 + 10, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCats(ctx: CanvasRenderingContext2D) {
    const beatRot = this.beat % 2 ? 0.1 : -0.1;
    for (const c of this.cats) {
      if (!c.alive) continue;
      const p = this.catPos(c);
      const wob = Math.sin(this.t * 3 + c.col * 0.7 + c.row) * 2;
      sprite(ctx, this.img[c.img], p.x, p.y + wob, 54, { rot: beatRot * (c.row % 2 ? 1 : -1), flip: this.fdir < 0 });
    }
  }

  private drawBoss(ctx: CanvasRenderingContext2D) {
    const b = this.boss!;
    if (b.suck > 0) {
      // cône d'aspiration
      ctx.save();
      const grad = ctx.createLinearGradient(0, b.y + 80, 0, GROUND);
      grad.addColorStop(0, "rgba(200,220,255,0.35)");
      grad.addColorStop(1, "rgba(200,220,255,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(b.x - 30, b.y + 80);
      ctx.lineTo(b.x + 30, b.y + 80);
      ctx.lineTo(b.x + 200, GROUND);
      ctx.lineTo(b.x - 200, GROUND);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const k = (this.t * 1.6 + i / 6) % 1;
        const y = GROUND - k * (GROUND - b.y - 80);
        const half = 30 + (1 - k) * 170;
        ctx.beginPath();
        ctx.moveTo(b.x - half, y);
        ctx.quadraticCurveTo(b.x, y - 20, b.x + half, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    const shake = b.suck > 0 ? Math.sin(this.t * 60) * 3 : 0;
    const img = b.hurt > 0 ? this.scaredImgs["hero-aspirateur"] : this.img["hero-aspirateur"];
    sprite(ctx, img, b.x + shake, b.y + 90, 220, { ay: 1, rot: Math.sin(this.t * 2) * 0.05, flip: b.vx > 0 });
    // barre de vie
    const w = 260;
    toonRect(ctx, W / 2 - w / 2 - 4, 96, w + 8, 20, 10, "rgba(26,16,32,0.7)", 3);
    toonRect(ctx, W / 2 - w / 2, 100, (w * b.hp) / b.max, 12, 6, b.hp < b.max * 0.4 ? "#ff5050" : "#ffb020", 0);
    text(ctx, "L'ASPIRATEUR", W / 2, 132, 18, "#ff8080");
  }

  private drawShots(ctx: CanvasRenderingContext2D) {
    for (const s of this.shots) {
      if (s.kind === "bone") bone(ctx, s.x, s.y, 26, s.spin);
      else if (s.kind === "hairball") hairball(ctx, s.x, s.y, s.r, C.catPurple, s.spin);
      else hairball(ctx, s.x, s.y, s.r, "#9aa3ad", s.spin);
    }
  }

  private drawPowers(ctx: CanvasRenderingContext2D) {
    for (const p of this.powers) {
      const bob = Math.sin(this.t * 6 + p.x) * 3;
      ctx.save();
      ctx.globalAlpha = 0.5;
      star(ctx, p.x, p.y + bob, 26, "#fff8", this.t * 2, 0);
      ctx.restore();
      toonRect(ctx, p.x - 18, p.y - 18 + bob, 36, 36, 10, { double: "#ffcf3f", rapid: "#ff7a3d", shield: "#7fe0ff", life: "#ff8cc0" }[p.kind], 3);
      if (p.kind === "life") heart(ctx, p.x, p.y + bob, 20);
      else if (p.kind === "shield") {
        ctx.strokeStyle = C.red;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(p.x, p.y + bob, 9, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        bone(ctx, p.x - (p.kind === "double" ? 5 : 0), p.y + bob, 18, -0.8);
        if (p.kind === "double") bone(ctx, p.x + 5, p.y + bob, 18, 0.8);
        else text(ctx, "»", p.x + 9, p.y + bob + 8, 14, "#fff");
      }
    }
  }

  private drawHud(ctx: CanvasRenderingContext2D) {
    toonRect(ctx, 12, 12, W - 24, 58, 20, "rgba(26,16,32,0.55)", 0);
    moonCoin(ctx, 40, 41, 15, this.t * 2);
    text(ctx, this.score.toLocaleString("fr-FR"), 62, 43, 28, "#fff", { align: "left" });
    for (let i = 0; i < this.lives; i++) heart(ctx, 248 + i * 26, 42, 26);
    text(ctx, this.isBossWave() ? "Boss !" : `Vague ${this.wave}`, 432, 43, 22, C.goldLight, { align: "left" });
    const y = GROUND + 30;
    const bars: [string, number, number, string][] = [];
    if (this.double > 0) bars.push(["Double os", this.double, 10, "#ffcf3f"]);
    if (this.rapid > 0) bars.push(["Rafale", this.rapid, 8, "#ff7a3d"]);
    let x = 16;
    for (const [label, v, max, col] of bars) {
      rr(ctx, x, y - 10, 120, 20, 10);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fill();
      rr(ctx, x, y - 10, (120 * v) / max, 20, 10);
      ctx.fillStyle = col;
      ctx.fill();
      text(ctx, label, x + 60, y + 1, 14, "#fff");
      x += 130;
    }
  }

  private render() {
    const ctx = this.stage.ctx;
    this.stage.begin();
    ctx.save();
    this.fx.applyShake(ctx);
    this.drawBackground(ctx);
    for (const s of this.shields) ctx.drawImage(s.canvas, s.x, s.y, SHIELD_W, SHIELD_H);
    this.drawCats(ctx);
    if (this.boss) this.drawBoss(ctx);
    if (this.coco) {
      const flap = Math.sin(this.t * 14) * 0.08;
      sprite(ctx, this.img["hero-coco"], this.coco.x, 70 + Math.sin(this.t * 4) * 8, 74, { rot: flap + this.coco.dir * 0.25, flip: this.coco.dir < 0 });
    }
    this.drawPowers(ctx);
    this.drawShots(ctx);
    this.drawPlayer(ctx);
    this.fx.draw(ctx);
    ctx.restore();
    if (this.mode !== "idle") this.drawHud(ctx);
    if (this.mode === "wave") {
      const s = 1 + Math.max(0, 0.4 - this.modeT) * 2;
      ctx.save();
      ctx.translate(W / 2, H / 2 - 40);
      ctx.scale(s, s);
      text(ctx, this.isBossWave() ? "Attention : l'Aspirateur !" : `Vague ${this.wave}`, 0, 0, this.isBossWave() ? 34 : 50, this.isBossWave() ? "#ff8080" : C.goldLight);
      ctx.restore();
    }
    this.fx.drawFlash(ctx, W, H);
  }
}

export async function createInvasion(canvas: HTMLCanvasElement, hooks: GameHooks): Promise<Game> {
  const img = await assetsReady(SPRITES);
  return new InvasionGame(canvas, hooks, img);
}
