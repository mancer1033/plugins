/*
 * Эффекты при клике для HoverAnimations.
 *
 * При клике из точки нажатия вылетает «салют» из частиц (искры, звёздочки, сердечки, конфетти и т.д.)
 * и, если включено, расходится кольцо-волна.
 *
 * Как это не грузит ПК:
 *  • у каждого эффекта свой МАЛЕНЬКИЙ холст только вокруг точки клика (а не на весь экран) — на 1080p это
 *    в 5–10 раз меньше пикселей для создания, очистки и композитинга;
 *  • в покое нет ни холстов, ни таймеров, ни цикла анимации;
 *  • режим «Экономно» (по умолчанию): лимит FPS, меньше частиц, пауза между кликами;
 *  • если кадр считается долго, новые клики автоматически получают меньше частиц;
 *  • клики проходят сквозь холст (pointer-events: none).
 * Рисунки частиц берутся из particles.ts, чтобы выглядели так же, как фоновые частицы.
 */

import { KINDS, rgba, validColor } from "./particles";

export interface ClickSettings {
    enabled: boolean;
    type: string;
    count: number;     // частиц за один клик
    size: number;      // % (100 = обычный)
    speed: number;     // % разлёта (100 = обычный)
    duration: number;  // мс жизни частиц
    gravity: string;   // "down" | "none" | "up"
    color: string;     // свой цвет, "" = родные цвета типа
    ring: boolean;     // кольцо-волна
    button: string;    // "left" | "any"
    where: string;     // "all" | "interactive"
    performance: string; // "eco" | "normal" | "max"
}

export const CLICK_PERF_LIST: [string, string][] = [
    ["eco", "🍃 Экономно (рекомендуется)"],
    ["normal", "Обычно"],
    ["max", "Максимум (грузит сильнее)"]
];

interface Limits {
    capScale: number;  // максимум разрешения холста относительно css-пикселей
    alive: number;     // сколько частиц может жить одновременно
    perClick: number;  // потолок частиц за один клик
    fps: number;       // 0 = как у монитора
    cooldown: number;  // мс паузы между эффектами (защита от спама)
    budget: number;    // мс на кадр, выше — автоматически уменьшаем число частиц
}

const LIMITS: Record<string, Limits> = {
    eco: { capScale: 1, alive: 100, perClick: 20, fps: 40, cooldown: 80, budget: 2.5 },
    normal: { capScale: 1.25, alive: 250, perClick: 50, fps: 60, cooldown: 35, budget: 4 },
    max: { capScale: 2, alive: 400, perClick: 120, fps: 0, cooldown: 0, budget: Infinity }
};

export const CLICK_LIST: [string, string][] = [
    ["sparks", "🔥 Искры"],
    ["stars", "⭐ Звёздочки"],
    ["hearts", "💖 Сердечки"],
    ["confetti", "🎉 Конфетти"],
    ["snowflakes", "❅ Снежинки"],
    ["snow", "❄ Снежные брызги"],
    ["sakura", "🌸 Лепестки сакуры"],
    ["autumn", "🍂 Листья"],
    ["bubbles", "○ Пузырьки"],
    ["glow", "✨ Светящаяся пыль"],
    ["ripple", "◎ Только волна (кольцо)"],
    ["random", "🎲 Случайный набор"]
];

// какой рисунок из particles.ts использовать для каждого эффекта
const KIND_OF: Record<string, string> = {
    sparks: "embers",
    stars: "stars",
    hearts: "hearts",
    confetti: "confetti",
    snowflakes: "snowflakes",
    snow: "snow",
    sakura: "sakura",
    autumn: "autumn",
    bubbles: "bubbles",
    glow: "fireflies"
};
const RANDOM_POOL = Object.keys(KIND_OF);

const CANVAS_CLASS = "ha-click-canvas";
const INTERACTIVE =
    "a,button,summary,[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=link],[role=treeitem],[class*=clickable],[class*=interactive]";

interface CP {
    x: number; y: number;   // координаты внутри холста этого эффекта
    vx: number; vy: number;
    rot: number; vr: number;
    phase: number;
    age: number; life: number;
    g: number;              // «гравитация», px/с²
    drag: number;
    flip: boolean;
    spr: HTMLCanvasElement;
    d: number;              // размер спрайта в css-пикселях
}

interface Ring {
    x: number; y: number;
    age: number; life: number;
    maxR: number;
    rgb: string;            // "r,g,b" — разбираем цвет один раз, а не на каждом кадре
}

// Один эффект = один маленький холст
interface Burst {
    cv: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    ox: number; oy: number; // положение холста на экране (css px)
    sc: number;             // разрешение этого холста
    parts: CP[];
    rings: Ring[];
    dirty: { x: number; y: number; w: number; h: number } | null; // что нарисовано в прошлом кадре
}

let getSettings: (() => ClickSettings) | null = null;
let listening = false;
const bursts: Burst[] = [];
let raf = 0;
let last = 0;
let lim: Limits = LIMITS.eco;
let load = 1;          // 0.3..1: во сколько раз урезаем число частиц, если ПК не успевает
let costAvg = 0;       // сглаженное время подготовки кадра, мс
let frames = 0;
let lastBurst = 0;

const sprites = new Map<string, HTMLCanvasElement>();
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function sprite(name: string, color: string, sizeCss: number, sc: number): HTMLCanvasElement {
    const s = Math.max(1.5, sizeCss * sc);
    const key = `${name}|${color}|${s.toFixed(1)}`;
    let cv = sprites.get(key);
    if (cv) return cv;

    const dim = Math.ceil(s * 2) + 4;
    cv = document.createElement("canvas");
    cv.width = cv.height = dim;
    const c = cv.getContext("2d")!;
    c.translate(dim / 2, dim / 2);
    KINDS[name].draw(c, s, color);
    // кэш не должен расти бесконечно, если крутят размер/цвет
    if (sprites.size > 200) sprites.clear();
    sprites.set(key, cv);
    return cv;
}

function rgbOf(color: string): string {
    const m = rgba(color, 1).match(/[\d.]+/g);
    return m && m.length >= 3 ? `${m[0]},${m[1]},${m[2]}` : "255,255,255";
}

// ───────────────────────────── кадр ─────────────────────────────

function drawBurst(b: Burst, dt: number): boolean {
    const { ctx, sc } = b;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (b.dirty) ctx.clearRect(b.dirty.x, b.dirty.y, b.dirty.w, b.dirty.h);

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;

    // кольца-волны (массив уплотняем на месте, без splice)
    let n = 0;
    for (let i = 0; i < b.rings.length; i++) {
        const r = b.rings[i];
        r.age += dt;
        const t = r.age / r.life;
        if (t >= 1) continue;
        b.rings[n++] = r;

        const ease = 1 - Math.pow(1 - t, 3);
        const radius = 4 + r.maxR * ease;
        const lw = 0.8 + 3 * (1 - t);
        ctx.setTransform(sc, 0, 0, sc, 0, 0);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(${r.rgb},${(0.85 * (1 - t)).toFixed(3)})`;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();

        const e = radius + lw + 2;
        if (r.x - e < x0) x0 = r.x - e;
        if (r.y - e < y0) y0 = r.y - e;
        if (r.x + e > x1) x1 = r.x + e;
        if (r.y + e > y1) y1 = r.y + e;
    }
    b.rings.length = n;

    // частицы
    n = 0;
    for (let i = 0; i < b.parts.length; i++) {
        const p = b.parts[i];
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) continue;
        b.parts[n++] = p;

        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vy = p.vy * k + p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        p.phase += dt * 8;

        // первые ~65% жизни полностью видны, затем плавно тают
        const a = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
        const sz = (1 - 0.35 * t) * sc;
        const cos = Math.cos(p.rot) * sz;
        const sin = Math.sin(p.rot) * sz;
        const fy = p.flip ? Math.cos(p.phase) : 1;

        ctx.globalAlpha = a;
        ctx.setTransform(cos, sin, -sin * fy, cos * fy, p.x * sc, p.y * sc);
        ctx.drawImage(p.spr, -p.d / 2, -p.d / 2, p.d, p.d);

        const e = p.d * 0.8; // с запасом на поворот
        if (p.x - e < x0) x0 = p.x - e;
        if (p.y - e < y0) y0 = p.y - e;
        if (p.x + e > x1) x1 = p.x + e;
        if (p.y + e > y1) y1 = p.y + e;
    }
    b.parts.length = n;

    ctx.globalAlpha = 1;

    // запоминаем нарисованную область для очистки в следующем кадре
    if (x1 > x0) {
        const cw = b.cv.width, ch = b.cv.height;
        const dx = Math.max(0, Math.floor(x0 * sc) - 2);
        const dy = Math.max(0, Math.floor(y0 * sc) - 2);
        b.dirty = {
            x: dx,
            y: dy,
            w: Math.max(0, Math.min(cw, Math.ceil(x1 * sc) + 2) - dx),
            h: Math.max(0, Math.min(ch, Math.ceil(y1 * sc) + 2) - dy)
        };
    } else {
        b.dirty = null;
    }

    return b.parts.length > 0 || b.rings.length > 0;
}

function frame(now: number): void {
    raf = requestAnimationFrame(frame);

    // лимит FPS: на лишних кадрах не делаем вообще ничего
    const gap = lim.fps > 0 ? 1000 / lim.fps : 0;
    const elapsed = now - last;
    if (gap && elapsed < gap * 0.9) return;
    last = now;

    const dt = Math.min(0.05, Math.max(0.001, elapsed / 1000));
    const t0 = performance.now();

    for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        if (!drawBurst(b, dt)) {
            b.cv.remove(); // эффект отыграл — холст уничтожаем
            bursts.splice(i, 1);
        }
    }

    // авто-экономия: если кадр считается долго, следующие клики получают меньше частиц
    costAvg = costAvg * 0.8 + (performance.now() - t0) * 0.2;
    if (++frames % 15 === 0) {
        if (costAvg > lim.budget) load = Math.max(0.3, load * 0.8);
        else if (costAvg < lim.budget * 0.5) load = Math.min(1, load + 0.05);
    }

    // всё отыграло — останавливаем цикл, ничего не потребляем
    if (!bursts.length) {
        cancelAnimationFrame(raf);
        raf = 0;
    }
}

function startLoop(): void {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
}

// ───────────────────────────── взрыв при клике ─────────────────────────────

const aliveCount = () => bursts.reduce((n, b) => n + b.parts.length, 0);

function burst(x: number, y: number, S: ClickSettings): void {
    lim = LIMITS[S.performance] ?? LIMITS.eco;

    const ringOnly = S.type === "ripple";
    const custom = validColor(S.color) ? S.color : "";
    const sizeMul = Math.max(0.2, S.size / 100);
    const speedMul = Math.max(0.2, S.speed / 100);
    const life = Math.max(0.2, S.duration / 1000);
    const g = S.gravity === "none" ? 0 : S.gravity === "up" ? -260 : 520;

    // ── считаем, как далеко могут улететь частицы, и делаем холст ровно такого размера ──
    const lifeMax = life * 1.1;
    const kMin = 1.7; // самое слабое «трение» среди частиц = самый дальний разлёт
    const reach = (500 * speedMul / kMin) * (1 - Math.exp(-kMin * lifeMax));
    let up = reach, down = reach;
    if (g !== 0) {
        const ga = Math.abs(g);
        const v0 = 380 * speedMul;
        const far = (ga / kMin) * lifeMax + ((v0 - ga / kMin) / kMin) * (1 - Math.exp(-kMin * lifeMax));
        if (g > 0) down = Math.max(reach, far);
        else up = Math.max(reach, far);
    }
    const pad = 20 * sizeMul + 16;
    const ringR = S.ring || ringOnly ? 38 * sizeMul + 14 + 8 : 0;
    const hx = Math.max(reach, ringR) + pad;
    const hyUp = Math.max(up, ringR) + pad;
    const hyDown = Math.max(down, ringR) + pad;

    const vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(0, Math.floor(x - hx));
    const top = Math.max(0, Math.floor(y - hyUp));
    const right = Math.min(vw, Math.ceil(x + hx));
    const bottom = Math.min(vh, Math.ceil(y + hyDown));
    const bw = right - left, bh = bottom - top;
    if (bw < 8 || bh < 8) return;

    const sc = Math.max(0.5, Math.min(window.devicePixelRatio || 1, lim.capScale));
    const cv = document.createElement("canvas");
    cv.className = CANVAS_CLASS;
    cv.width = Math.max(1, Math.round(bw * sc));
    cv.height = Math.max(1, Math.round(bh * sc));
    cv.style.cssText =
        `position:fixed;left:${left}px;top:${top}px;width:${bw}px;height:${bh}px;` +
        "pointer-events:none;z-index:2147483000;contain:strict;";
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const b: Burst = { cv, ctx, ox: left, oy: top, sc, parts: [], rings: [], dirty: null };
    const lx = x - left, ly = y - top; // точка клика внутри холста

    if (S.ring || ringOnly) {
        b.rings.push({
            x: lx, y: ly,
            age: 0,
            life: Math.min(life, 0.7) + 0.1,
            maxR: 38 * sizeMul + 14,
            rgb: rgbOf(custom || (ringOnly ? "#8ea1ff" : (KINDS[KIND_OF[S.type]]?.palette[0] ?? "#8ea1ff")))
        });
    }

    if (!ringOnly) {
        const pool = S.type === "random" ? RANDOM_POOL : [KIND_OF[S.type] ? S.type : "sparks"];
        const n = Math.max(1, Math.min(lim.perClick, Math.round(S.count * load)));

        for (let i = 0; i < n; i++) {
            const effect = pool[(Math.random() * pool.length) | 0];
            const kind = KINDS[KIND_OF[effect]];
            let size = rnd(kind.size[0], kind.size[1]);
            if (size < 5) size *= 1.6; // мелкие частицы (снег, искры) для клика делаем заметнее
            size = Math.max(1.5, Math.round(size * sizeMul * 2) / 2);

            const color = custom || kind.palette[(Math.random() * kind.palette.length) | 0];
            const spr = sprite(KIND_OF[effect], color, size, sc);

            const angle = rnd(0, Math.PI * 2);
            const v = rnd(140, 380) * speedMul;
            const bias = g > 0 ? -120 * speedMul : 0; // при гравитации «подбрасываем» вверх, потом падают

            b.parts.push({
                x: lx, y: ly,
                vx: Math.cos(angle) * v,
                vy: Math.sin(angle) * v + bias,
                rot: rnd(0, Math.PI * 2),
                vr: kind.spin[1] ? rnd(kind.spin[0], kind.spin[1]) * 2 : rnd(-2, 2),
                phase: rnd(0, Math.PI * 2),
                age: 0,
                life: life * rnd(0.7, 1.1),
                g,
                drag: kind.flip ? 2.4 : 1.7,
                flip: !!kind.flip,
                spr,
                d: spr.width / sc
            });
        }
    }

    // общий потолок живых частиц: самые старые эффекты убираем целиком
    let total = aliveCount() + b.parts.length;
    while (total > lim.alive && bursts.length) {
        const old = bursts.shift()!;
        total -= old.parts.length;
        old.cv.remove();
    }

    document.body.appendChild(cv);
    bursts.push(b);
    startLoop();
}

// ───────────────────────────── обработчик клика ─────────────────────────────

function onPointerDown(e: PointerEvent): void {
    const S = getSettings?.();
    if (!S || !S.enabled || !e.isTrusted) return;
    if (S.button !== "any" && e.button !== 0) return;
    if (S.where === "interactive" && !(e.target as Element | null)?.closest?.(INTERACTIVE)) return;

    // пауза между эффектами: частые клики не превращаются в нагрузку
    const now = performance.now();
    if (now - lastBurst < (LIMITS[S.performance] ?? LIMITS.eco).cooldown) return;
    lastBurst = now;

    burst(e.clientX, e.clientY, S);
}

function clearBursts(): void {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    for (const burst of bursts) burst.cv.remove();
    bursts.length = 0;
    document.querySelectorAll(`canvas.${CANVAS_CLASS}`).forEach(c => c.remove());
    load = 1;
    costAvg = 0;
}

/** Подключает глобальный обработчик только пока кликовые эффекты реально включены. */
export function refreshClickEffects(): void {
    const enabled = !!getSettings?.().enabled;
    if (enabled && !listening) {
        window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
        listening = true;
    } else if (!enabled) {
        if (listening) window.removeEventListener("pointerdown", onPointerDown, true);
        listening = false;
        clearBursts();
        sprites.clear();
    }
}

export function startClickEffects(getter: () => ClickSettings): void {
    getSettings = getter;
    refreshClickEffects();
}

export function stopClickEffects(): void {
    if (listening) window.removeEventListener("pointerdown", onPointerDown, true);
    listening = false;
    clearBursts();
    sprites.clear();
    getSettings = null;
}