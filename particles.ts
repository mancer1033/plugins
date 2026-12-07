/*
 * Частицы для HoverAnimations («зимняя обнова»):
 * снег, снежинки, осенние листья, сакура, дождь, светлячки, звёзды, пузырьки, конфетти, сердечки, искры.
 *
 * Рисуется на одном прозрачном <canvas> поверх Discord (клики проходят сквозь него).
 * Спрайты частиц рисуются один раз и кэшируются, поэтому нагрузка маленькая.
 * Модуль ничего не знает про Discord: настройки ему передаёт index.tsx.
 */

export interface ParticleSettings {
    enabled: boolean;
    type: string;
    count: number;
    speed: number;   // % (100 = обычная)
    size: number;    // % (100 = обычный)
    wind: number;    // -100..100, минус = влево
    opacity: number; // %
    color: string;   // свой цвет, "" = по умолчанию для типа
    fps: number;     // 0 = как у монитора (самое плавное), иначе 30 или 60
    layer: string;   // "top" | "under"
    frost: boolean;  // морозная кайма по краям экрана
    quality: string; // "low" | "normal" | "high" — разрешение холста
    pauseBlur: boolean; // ставить на паузу, когда окно Discord не в фокусе
    auto: boolean;   // автоматически снижать количество частиц, если тормозит
}

export const PARTICLE_LIST: [string, string][] = [
    ["auto", "🗓 По времени года (авто)"],
    ["snow", "❄ Снег"],
    ["snowflakes", "❅ Снежинки (кристаллы)"],
    ["autumn", "🍂 Осенние листья"],
    ["sakura", "🌸 Лепестки сакуры"],
    ["rain", "🌧 Дождь"],
    ["fireflies", "✨ Светлячки"],
    ["stars", "⭐ Звёздная пыль"],
    ["bubbles", "○ Пузырьки"],
    ["confetti", "🎉 Конфетти"],
    ["hearts", "💖 Сердечки"],
    ["embers", "🔥 Искры / угольки"]
];

const CANVAS_ID = "ha-particles-canvas";
const FROST_ID = "ha-particles-frost";
const MAX_PARTICLES = 600;

// ───────────────────────────── цвет ─────────────────────────────

const probe = document.createElement("canvas").getContext("2d")!;

export function validColor(c: string): boolean {
    if (!c) return false;
    probe.fillStyle = "#010203";
    probe.fillStyle = c;
    return String(probe.fillStyle) !== "#010203" || c.trim().toLowerCase() === "#010203";
}

export function rgba(color: string, a: number): string {
    probe.fillStyle = "#000000";
    probe.fillStyle = color;
    const v = String(probe.fillStyle);
    if (v[0] === "#") {
        const n = parseInt(v.slice(1), 16);
        return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    const m = v.match(/[\d.]+/g);
    return m && m.length >= 3 ? `rgba(${m[0]},${m[1]},${m[2]},${a})` : `rgba(255,255,255,${a})`;
}

// ───────────────────────────── как рисуется каждая частица ─────────────────────────────
// Все функции рисуют вокруг (0,0), s — «радиус» в пикселях спрайта.

export type DrawFn = (c: CanvasRenderingContext2D, s: number, color: string) => void;

const drawSoft: DrawFn = (c, s, color) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s);
    g.addColorStop(0, rgba(color, 1));
    g.addColorStop(0.55, rgba(color, 0.85));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, s, 0, Math.PI * 2);
    c.fill();
};

const drawFlake: DrawFn = (c, s, color) => {
    c.strokeStyle = color;
    c.lineCap = "round";
    c.lineWidth = Math.max(1, s / 7);
    for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate((i * Math.PI) / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -s);
        c.moveTo(0, -s * 0.55);
        c.lineTo(s * 0.28, -s * 0.8);
        c.moveTo(0, -s * 0.55);
        c.lineTo(-s * 0.28, -s * 0.8);
        c.stroke();
        c.restore();
    }
};

const drawLeaf: DrawFn = (c, s, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, -s);
    c.bezierCurveTo(s * 0.85, -s * 0.5, s * 0.75, s * 0.6, 0, s);
    c.bezierCurveTo(-s * 0.75, s * 0.6, -s * 0.85, -s * 0.5, 0, -s);
    c.fill();
    c.strokeStyle = "rgba(0,0,0,0.28)";
    c.lineWidth = Math.max(1, s / 9);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(0, -s * 0.85);
    c.lineTo(0, s * 1.0);
    c.stroke();
};

const drawPetal: DrawFn = (c, s, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, s);
    c.bezierCurveTo(s * 0.95, s * 0.45, s * 0.85, -s * 0.7, s * 0.18, -s);
    c.lineTo(0, -s * 0.72);
    c.lineTo(-s * 0.18, -s);
    c.bezierCurveTo(-s * 0.85, -s * 0.7, -s * 0.95, s * 0.45, 0, s);
    c.fill();
};

const drawDrop: DrawFn = (c, s, color) => {
    const g = c.createLinearGradient(0, -s, 0, s);
    g.addColorStop(0, rgba(color, 0));
    g.addColorStop(1, rgba(color, 1));
    c.strokeStyle = g;
    c.lineWidth = Math.max(1, s / 8);
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(0, -s);
    c.lineTo(0, s);
    c.stroke();
};

const drawFirefly: DrawFn = (c, s, color) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s);
    g.addColorStop(0, rgba(color, 1));
    g.addColorStop(0.25, rgba(color, 0.7));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, s, 0, Math.PI * 2);
    c.fill();
};

const drawStar: DrawFn = (c, s, color) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s);
    g.addColorStop(0, rgba(color, 0.5));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, s, 0, Math.PI * 2);
    c.fill();

    const k = s * 0.12;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, -s);
    c.quadraticCurveTo(k, -k, s, 0);
    c.quadraticCurveTo(k, k, 0, s);
    c.quadraticCurveTo(-k, k, -s, 0);
    c.quadraticCurveTo(-k, -k, 0, -s);
    c.fill();
};

const drawBubble: DrawFn = (c, s, color) => {
    const r = s - 1;
    c.fillStyle = rgba(color, 0.1);
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = rgba(color, 0.75);
    c.lineWidth = Math.max(1, s / 12);
    c.stroke();
    c.strokeStyle = "rgba(255,255,255,0.85)";
    c.lineCap = "round";
    c.beginPath();
    c.arc(0, 0, r * 0.65, Math.PI * 1.1, Math.PI * 1.45);
    c.stroke();
};

const drawConfetti: DrawFn = (c, s, color) => {
    c.fillStyle = color;
    c.fillRect(-s, -s * 0.5, s * 2, s);
};

const drawHeart: DrawFn = (c, s, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, s * 0.9);
    c.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.0, 0, -s * 0.35);
    c.bezierCurveTo(s * 0.6, -s * 1.0, s * 1.3, -s * 0.1, 0, s * 0.9);
    c.fill();
};

const drawEmber: DrawFn = (c, s, color) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, s);
    g.addColorStop(0, "rgba(255,245,200,1)");
    g.addColorStop(0.25, rgba(color, 0.95));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, s, 0, Math.PI * 2);
    c.fill();
};

// ───────────────────────────── виды частиц ─────────────────────────────

export interface Kind {
    palette: string[];
    motion: "fall" | "rise" | "wander";
    vy: [number, number];     // px/с (минус = вверх); у крупных частиц скорость больше (параллакс)
    size: [number, number];   // радиус, px
    swing: [number, number];  // амплитуда качания, px/с
    spin: [number, number];   // вращение, рад/с
    alpha: [number, number];
    draw: DrawFn;
    flip?: boolean;           // «кувыркается» (листья, лепестки, конфетти)
    align?: boolean;          // поворачивается по направлению движения (дождь)
    flicker?: boolean;
    blink?: boolean;          // плавно загорается и гаснет
    twinkle?: boolean;        // мерцает
    windMul?: number;
}

export const KINDS: Record<string, Kind> = {
    snow: {
        palette: ["#ffffff"], motion: "fall", vy: [35, 110], size: [1.5, 4.5], swing: [10, 30], spin: [0, 0],
        alpha: [0.55, 1], draw: drawSoft
    },
    snowflakes: {
        palette: ["#ffffff", "#dff1ff"], motion: "fall", vy: [28, 80], size: [5, 11], swing: [12, 35], spin: [-1, 1],
        alpha: [0.65, 1], draw: drawFlake
    },
    autumn: {
        palette: ["#d2691e", "#e07b00", "#c0392b", "#f0a500", "#a0522d", "#b5651d", "#e8a317"], motion: "fall",
        vy: [45, 100], size: [6, 12], swing: [30, 75], spin: [-2, 2], alpha: [0.85, 1], draw: drawLeaf, flip: true
    },
    sakura: {
        palette: ["#ffc0d3", "#ffb3c8", "#ffd1dc", "#ff9fb8", "#ffe0ea"], motion: "fall", vy: [32, 75],
        size: [4, 8], swing: [25, 60], spin: [-2, 2], alpha: [0.8, 1], draw: drawPetal, flip: true
    },
    rain: {
        palette: ["#9ec9ff"], motion: "fall", vy: [600, 1100], size: [8, 16], swing: [0, 0], spin: [0, 0],
        alpha: [0.25, 0.55], draw: drawDrop, align: true, windMul: 2
    },
    fireflies: {
        palette: ["#d8ff6b", "#f4ff8a", "#b6ff7a"], motion: "wander", vy: [-10, 10], size: [3, 7], swing: [0, 0],
        spin: [0, 0], alpha: [0.7, 1], draw: drawFirefly, blink: true
    },
    stars: {
        palette: ["#fff7c2", "#ffffff", "#ffe9a8", "#cfe8ff"], motion: "fall", vy: [8, 30], size: [3, 8],
        swing: [3, 10], spin: [-0.5, 0.5], alpha: [0.7, 1], draw: drawStar, twinkle: true
    },
    bubbles: {
        palette: ["#bfe9ff", "#d6f1ff", "#c8e8ff"], motion: "rise", vy: [-30, -90], size: [4, 16], swing: [8, 24],
        spin: [0, 0], alpha: [0.5, 0.9], draw: drawBubble
    },
    confetti: {
        palette: ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff", "#ff8fab"], motion: "fall",
        vy: [70, 160], size: [3, 6], swing: [20, 50], spin: [-4, 4], alpha: [0.9, 1], draw: drawConfetti, flip: true
    },
    hearts: {
        palette: ["#ff4d6d", "#ff758f", "#ff8fa3", "#e5383b", "#ffb3c1"], motion: "rise", vy: [-40, -100],
        size: [5, 12], swing: [10, 30], spin: [-0.5, 0.5], alpha: [0.75, 1], draw: drawHeart
    },
    embers: {
        palette: ["#ff6a00", "#ff9100", "#ffc300", "#ff3d00"], motion: "rise", vy: [-60, -160], size: [1.5, 4.5],
        swing: [10, 40], spin: [0, 0], alpha: [0.7, 1], draw: drawEmber, flicker: true
    }
};

function resolveType(t: string): string {
    if (t !== "auto") return KINDS[t] ? t : "snow";
    const m = new Date().getMonth(); // 0..11
    if (m === 11 || m <= 1) return "snow";       // дек–фев
    if (m <= 4) return "sakura";                  // мар–май
    if (m <= 7) return "fireflies";               // июн–авг
    return "autumn";                              // сен–ноя
}

// ───────────────────────────── состояние ─────────────────────────────

interface P {
    x: number; y: number;
    vx: number; vy: number;
    size: number;
    d: number;                 // размер спрайта в css-пикселях (считаем один раз)
    rot: number; vr: number;
    phase: number; freq: number;
    swing: number;
    alpha: number;
    spr: HTMLCanvasElement;    // готовый спрайт: на кадре строки и словари больше не создаём
    vis: number;               // 0..1: плавное появление и исчезновение (при включении и авто-снижении)
}

let getSettings: (() => ParticleSettings) | null = null;
let cur: ParticleSettings | null = null;
let kindName = "snow";
let kind: Kind = KINDS.snow;
let palette: string[] = KINDS.snow.palette;
let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let frostEl: HTMLDivElement | null = null;
let parts: P[] = [];
let active = 0;       // сколько частиц сейчас реально рисуем (авто-снижение уменьшает это число)
let baseCount = 0;
let raf = 0;
let lastDraw = 0;
let w = 0;
let h = 0;
let scale = 1;        // масштаб холста (разрешение рисования / css-пиксели)
let listening = false;
let resizeTimer: number | undefined;

// статистика для авто-снижения нагрузки
let costAvg = 0;      // сколько мс уходит на подготовку кадра
let intervalAvg = 33; // реальный интервал между кадрами
let statTime = 0;
let dtAvg = 1 / 60;   // сглаженный шаг времени

const sprites = new Map<string, HTMLCanvasElement>();

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const lerp = (r: [number, number], t: number) => r[0] + (r[1] - r[0]) * t;

function sprite(name: string, color: string, sizeCss: number): HTMLCanvasElement {
    const s = Math.max(1.5, sizeCss * scale);
    const key = `${name}|${color}|${s.toFixed(1)}`;
    let cv = sprites.get(key);
    if (cv) return cv;

    const dim = Math.ceil(s * 2) + 4;
    cv = document.createElement("canvas");
    cv.width = cv.height = dim;
    const c = cv.getContext("2d")!;
    c.translate(dim / 2, dim / 2);
    KINDS[name].draw(c, s, color);
    sprites.set(key, cv);
    return cv;
}

function spawn(S: ParticleSettings, anywhere: boolean): P {
    const t = Math.random();
    const size = Math.round(lerp(kind.size, t) * (S.size / 100) * 2) / 2 || 1;
    const m = size * 2 + 20;
    const wander = kind.motion === "wander";

    let y: number;
    if (anywhere || wander) y = rnd(0, h);
    else y = kind.motion === "rise" ? h + m : -m;

    const spr = sprite(kindName, palette[(Math.random() * palette.length) | 0], size);

    return {
        x: rnd(-m, w + m),
        y,
        vx: wander ? rnd(-15, 15) : 0,
        vy: wander ? rnd(-15, 15) : lerp(kind.vy, t),
        size,
        d: spr.width / scale,
        rot: rnd(0, Math.PI * 2),
        vr: rnd(kind.spin[0], kind.spin[1]),
        phase: rnd(0, Math.PI * 2),
        freq: kind.blink ? rnd(0.5, 1.4) : rnd(0.6, 1.6),
        swing: rnd(kind.swing[0], kind.swing[1]),
        alpha: rnd(kind.alpha[0], kind.alpha[1]),
        spr,
        vis: 0
    };
}

function rebuild(S: ParticleSettings): void {
    kindName = resolveType(S.type);
    kind = KINDS[kindName];
    palette = validColor(S.color) ? [S.color] : kind.palette;
    sprites.clear();
    baseCount = Math.max(0, Math.min(MAX_PARTICLES, Math.round(S.count)));
    parts = [];
    for (let i = 0; i < baseCount; i++) parts.push(spawn(S, true));
    active = baseCount;
    costAvg = 0;
    intervalAvg = 1000 / (S.fps > 0 ? S.fps : 60);
    statTime = 0;
}

// ───────────────────────────── canvas ─────────────────────────────

function zIndex(S: ParticleSettings): number {
    return S.layer === "under" ? 999 : 2147482000;
}

function ensureCanvas(S: ParticleSettings): void {
    if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.id = CANVAS_ID;
        // will-change/contain: холст живёт в своём слое, и Discord под ним не перерисовывается на каждом кадре
        canvas.style.cssText =
            "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;will-change:transform;contain:strict;";
        document.body.appendChild(canvas);
        ctx = canvas.getContext("2d");
    }
    canvas.style.zIndex = String(zIndex(S));
}

/** Разрешение рисования: чем ниже, тем меньше нагрузка (частицы мягкие, разницы почти не видно). */
function renderScale(S: ParticleSettings): number {
    const ratio = window.devicePixelRatio || 1;
    let cap = 1;
    let maxPx = 2.1e6;
    if (S.quality === "normal") { cap = 1.5; maxPx = 4e6; }
    else if (S.quality === "high") { cap = 2; maxPx = Infinity; }

    let sc = Math.min(ratio, cap);
    const px = w * h * sc * sc;
    if (px > maxPx) sc *= Math.sqrt(maxPx / px);
    return Math.max(0.5, sc);
}

function resize(S: ParticleSettings): void {
    if (!canvas) return;
    w = window.innerWidth;
    h = window.innerHeight;
    scale = renderScale(S);
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
}

function applyFrost(S: ParticleSettings): void {
    if (!S.frost) {
        frostEl?.remove();
        frostEl = null;
        return;
    }
    if (!frostEl) {
        frostEl = document.createElement("div");
        frostEl.id = FROST_ID;
        document.body.appendChild(frostEl);
    }
    // обычный градиент вместо огромной blur-тени: рисуется один раз и ничего не стоит
    frostEl.style.cssText =
        "position:fixed;inset:0;pointer-events:none;" +
        `z-index:${zIndex(S) - 1};` +
        "background:radial-gradient(ellipse at center,rgba(190,225,255,0) 60%,rgba(170,210,255,.14) 82%,rgba(210,235,255,.34) 100%);";
}

// ───────────────────────────── авто-снижение нагрузки ─────────────────────────────

function adapt(target: number): void {
    const overloaded = costAvg > 5 || intervalAvg > target * 1.5;
    if (!overloaded) return;

    const minActive = Math.min(baseCount, Math.max(10, Math.ceil(baseCount * 0.25)));
    if (active <= minActive) return;

    active = Math.max(minActive, Math.floor(active * 0.8));
    costAvg = 0;                 // даём системе время и меряем заново
    intervalAvg = target;
}

// ───────────────────────────── кадр ─────────────────────────────

function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    if (!ctx || !canvas || !cur) return;

    const S = cur;
    const gap = S.fps > 0 ? 1000 / S.fps : 0;   // 0 = на каждый кадр монитора
    const elapsed = now - lastDraw;
    if (gap && elapsed < gap * 0.9) return;
    lastDraw = now;

    // Сглаженный шаг времени: разовое подвисание (сборщик мусора, Discord занят) не превращается в «прыжок»
    // частиц, они лишь на долю секунды чуть замедляются.
    const raw = Math.min(0.1, Math.max(0.001, elapsed / 1000));
    dtAvg += (raw - dtAvg) * 0.15;
    const dt = dtAvg;

    const t0 = performance.now();
    const sp = Math.max(0.05, S.speed / 100);
    const windPx = S.wind * 1.2 * (kind.windMul ?? 1);
    const opacity = S.opacity / 100;
    const kindTransform = !!(kind.flip || kind.align);
    const fadeStep = dt * 2; // полное появление/исчезновение ≈ 0.5 с

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    let dirty = false;   // стоит ли сейчас «особая» матрица (поворот/кувырок)
    let lastA = -1;

    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];

        // плавное появление / исчезновение вместо мгновенного «щёлк»
        if (i < active) {
            if (p.vis < 1) p.vis = Math.min(1, p.vis + fadeStep);
        } else if (p.vis > 0) {
            p.vis = Math.max(0, p.vis - fadeStep);
        } else {
            continue;
        }

        // движение
        p.phase += dt * p.freq * sp;
        if (kind.motion === "wander") {
            p.vx = Math.max(-30, Math.min(30, p.vx + rnd(-1, 1) * 80 * dt));
            p.vy = Math.max(-30, Math.min(30, p.vy + rnd(-1, 1) * 80 * dt));
            p.x += (p.vx + windPx * 0.3) * dt * sp;
            p.y += p.vy * dt * sp;
        } else {
            const sway = Math.cos(p.phase) * p.swing * p.freq;
            p.x += (windPx + sway) * dt * sp;
            p.y += p.vy * dt * sp;
        }
        p.rot += p.vr * dt * sp;

        // зацикливание
        const m = p.size * 2 + 20;
        if (p.x > w + m) p.x = -m;
        else if (p.x < -m) p.x = w + m;
        if (kind.motion === "fall") {
            if (p.y > h + m) { p.y = -m; p.x = rnd(-m, w + m); }
        } else if (kind.motion === "rise") {
            if (p.y < -m) { p.y = h + m; p.x = rnd(-m, w + m); }
        } else {
            if (p.y > h + m) p.y = -m;
            else if (p.y < -m) p.y = h + m;
        }

        // прозрачность
        let a = p.alpha * opacity * p.vis;
        if (kind.blink) { const b = Math.sin(p.phase); a *= b > 0 ? b * b : 0; }
        else if (kind.twinkle) a *= 0.55 + 0.45 * Math.sin(p.phase * 2);
        else if (kind.flicker) a *= 0.65 + 0.35 * Math.sin(p.phase * 5 + p.size);
        if (a <= 0.01) continue;
        if (a > 1) a = 1;
        if (a !== lastA) { ctx.globalAlpha = a; lastA = a; }

        if (kindTransform || p.vr !== 0) {
            // поворот / кувырок / наклон
            const rot = kind.align ? Math.atan2(-windPx, p.vy) : p.rot;
            const cos = Math.cos(rot) * scale;
            const sin = Math.sin(rot) * scale;
            const fy = kind.flip ? Math.cos(p.phase * 1.7 + p.size) : 1;
            ctx.setTransform(cos, sin, -sin * fy, cos * fy, p.x * scale, p.y * scale);
            dirty = true;
            ctx.drawImage(p.spr, -p.d / 2, -p.d / 2, p.d, p.d);
        } else {
            // быстрый путь (снег, светлячки, пузырьки, искры): без матриц, позиция дробная = плавное движение
            if (dirty) { ctx.setTransform(scale, 0, 0, scale, 0, 0); dirty = false; }
            ctx.drawImage(p.spr, p.x - p.d / 2, p.y - p.d / 2, p.d, p.d);
        }
    }

    ctx.globalAlpha = 1;

    // замеры для авто-снижения
    costAvg = costAvg * 0.9 + (performance.now() - t0) * 0.1;
    intervalAvg = intervalAvg * 0.9 + Math.min(elapsed, 250) * 0.1;
    statTime += elapsed;
    if (S.auto && statTime > 1500) {
        statTime = 0;
        adapt(S.fps > 0 ? 1000 / S.fps : 1000 / 60);
    }
}

// ───────────────────────────── управление ─────────────────────────────

function shouldRun(): boolean {
    if (!cur || !cur.enabled || !canvas) return false;
    if (document.hidden) return false;
    if (cur.pauseBlur && !document.hasFocus()) return false;
    return true;
}

/** Запускает/останавливает цикл анимации. На паузе картинка просто замирает и ничего не считается. */
function syncRun(): void {
    if (shouldRun()) {
        if (!raf) {
            lastDraw = performance.now();
            intervalAvg = 1000 / (cur && cur.fps > 0 ? cur.fps : 60);
            dtAvg = intervalAvg / 1000;
            statTime = 0;
            raf = requestAnimationFrame(frame);
        }
    } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
    }
}

function halt(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.clearTimeout(resizeTimer);
    canvas?.remove();
    canvas = null;
    ctx = null;
    frostEl?.remove();
    frostEl = null;
    parts = [];
    active = 0;
    sprites.clear();
}

function onResize(): void {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
        if (!canvas || !cur) return;
        resize(cur);
        rebuild(cur);
    }, 200);
}

/** Перечитать настройки и применить (вызывается при любом изменении настроек частиц). */
export function refreshParticles(): void {
    if (!getSettings) return;
    const S = getSettings();
    cur = S;

    if (!S.enabled) {
        halt();
        return;
    }

    ensureCanvas(S);
    resize(S);
    rebuild(S);
    applyFrost(S);
    syncRun();
}

export function startParticles(getter: () => ParticleSettings): void {
    getSettings = getter;
    if (!listening) {
        window.addEventListener("resize", onResize);
        window.addEventListener("blur", syncRun);
        window.addEventListener("focus", syncRun);
        document.addEventListener("visibilitychange", syncRun);
        listening = true;
    }
    refreshParticles();
}

export function stopParticles(): void {
    if (listening) {
        window.removeEventListener("resize", onResize);
        window.removeEventListener("blur", syncRun);
        window.removeEventListener("focus", syncRun);
        document.removeEventListener("visibilitychange", syncRun);
        listening = false;
    }
    halt();
    getSettings = null;
    cur = null;
}