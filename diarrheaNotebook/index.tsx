/*
 * Equicord plugin: Тетрадь поноса
 * ПКМ по пользователю -> "Написать в тетрадь поноса" / "Просмотреть тетрадь"
 *
 * - рука нарисована векторно (кожа, ногти, сухожилия, рукав, тень на бумаге)
 * - записал самого себя: ручка-рука уходит, экран заливает потёком, та же рука
 *   с салфеткой всё вытирает, и только потом тетрадь закрывается
 * - страница заполнилась: она остаётся лежать полной, новая открывается только
 *   когда пишешь следующее имя (тогда можно снова писать и уже записанных)
 *
 * Положи папку в src/equicordplugins/diarrheaNotebook/ и пересобери (pnpm build).
 */

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { User } from "@vencord/discord-types";
import { Menu, UserStore } from "@webpack/common";

/* ───────────────────────── настройки ───────────────────────── */

const settings = definePluginSettings({
    linesPerPage: {
        type: OptionType.NUMBER,
        description: "Сколько записей помещается на одну страницу (3–16)",
        default: 10
    },
    writeSpeed: {
        type: OptionType.NUMBER,
        description: "Задержка между буквами, мс (чем меньше, тем быстрее пишет рука)",
        default: 70
    },
    selfPoopEffect: {
        type: OptionType.BOOLEAN,
        description: "Эффект «весь экран в говне», если записать самого себя",
        default: true
    }
});

const maxLines = () => Math.min(16, Math.max(3, Math.round(settings.store.linesPerPage || 10)));
const writeDelay = () => Math.min(400, Math.max(10, settings.store.writeSpeed || 70));

/* ───────────────────────── константы и состояние ───────────────────────── */

interface Entry { id: string; name: string; }
interface NotebookState { page: number; entries: Entry[]; }

const STORE_KEY = "DiarrheaNotebook_state";
const LINE_H = 30;
const MAX_NAME = 20;
const TIP_X = 40; // кончик ручки в SVG
const TIP_Y = 36;
const LEAF_Z = 6;
const LEAF_ANGLE = -176; // страница лежит слева почти плашмя, чуть выше обложки (обложка -178)
const COVER_ANGLE = -178;

// ОДИН шрифт для всех ников, в тетради ник всегда пишется им
const FONT_STACK = `"Segoe Script","Bradley Hand","Lucida Handwriting","Comic Sans MS","Comic Neue",cursive`;

let state: NotebookState = { page: 1, entries: [] };
let destroyed = false;
let pending = 0;
let viewing = false;
let queue: Promise<unknown> = Promise.resolve();
let closeTimer: number | undefined;
let closeDelay = 1800;
let penHandSvg = "";
let napkinHandSvg = "";
let styleEl: HTMLStyleElement | null = null;
let fxRoot: HTMLElement | null = null;
let ui: Ui | null = null;
let measureCtx: CanvasRenderingContext2D | null = null;

interface Ui {
    root: HTMLElement;
    stage: HTMLElement;
    book: HTMLElement;
    page: HTMLElement;
    lines: HTMLElement;
    pageNo: HTMLElement;
    cover: HTMLElement;
    hand: HTMLElement;
    wob: HTMLElement;
    closeBtn: HTMLElement;
    handAway: boolean;
}

const saveState = () => DataStore.set(STORE_KEY, state);

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
async function wait(ms: number) {
    await sleep(ms);
    if (destroyed) throw new Error("plugin stopped");
}

/* ───────────────────────── стили ───────────────────────── */
// Всё анимируется только через transform/opacity — это работает на GPU и не грузит процессор.

const CSS = `
.vc-dn-root{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;pointer-events:none}
.vc-dn-dim{position:absolute;inset:0;background:rgba(0,0,0,.5);opacity:0;transition:opacity .6s}
.vc-dn-root.vc-dn-on .vc-dn-dim{opacity:1}
.vc-dn-stage{position:relative;width:300px;height:var(--vc-dn-h);perspective:1600px}

.vc-dn-book{position:absolute;inset:0;transform-style:preserve-3d;
  transform:translate(0,130vh) rotate(14deg);transition:transform .9s cubic-bezier(.2,.8,.2,1)}
.vc-dn-book.vc-dn-in{transform:translate(0,0) rotate(-3deg)}
.vc-dn-book.vc-dn-open{transform:translate(150px,0) rotate(0deg);transition:transform 1s ease-in-out}

.vc-dn-page{position:absolute;inset:0;background:#fdfcf5;border-radius:3px 8px 8px 3px;overflow:hidden;
  box-shadow:0 10px 40px rgba(0,0,0,.55), inset 10px 0 14px -10px rgba(0,0,0,.45)}
.vc-dn-margin{position:absolute;left:38px;top:0;bottom:0;width:2px;background:#e0534f;opacity:.8}
.vc-dn-lines{position:absolute;left:0;right:0;top:44px;height:calc(var(--vc-dn-lines) * ${LINE_H}px);
  background-image:repeating-linear-gradient(to bottom,transparent 0,transparent ${LINE_H - 1}px,#a9c3e6 ${LINE_H - 1}px,#a9c3e6 ${LINE_H}px)}
.vc-dn-line{height:${LINE_H}px;line-height:${LINE_H}px;padding-left:46px;text-indent:24px;white-space:pre;overflow:hidden;
  font-size:19px;font-weight:400;font-style:normal;color:#1b2a7a;text-transform:none;
  font-family:${FONT_STACK} !important}
.vc-dn-line *{font-family:inherit !important}
.vc-dn-caret{display:inline-block;width:0;height:1px}
.vc-dn-pageno{position:absolute;right:18px;bottom:10px;font:12px sans-serif;color:#8a8a8a}

.vc-dn-cover{position:absolute;inset:0;transform-origin:left center;transform-style:preserve-3d;
  transform:translateZ(3px) rotateY(0deg);transition:transform 1s ease-in-out}
.vc-dn-book.vc-dn-open .vc-dn-cover{transform:translateZ(3px) rotateY(${COVER_ANGLE}deg)}
.vc-dn-face{position:absolute;inset:0;backface-visibility:hidden;border-radius:3px 8px 8px 3px}
.vc-dn-front{background:linear-gradient(135deg,#4b3322,#6e4a30);box-shadow:0 10px 40px rgba(0,0,0,.55);
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
  border-left:10px solid #2e1f14}
.vc-dn-title{font:900 30px/1.1 Impact,"Arial Black",sans-serif;letter-spacing:2px;text-align:center;color:#e6c76a;
  text-shadow:0 2px 0 #2e1f14}
.vc-dn-emoji{font-size:64px}
.vc-dn-inside{transform:rotateY(180deg);background:linear-gradient(135deg,#5a3d2a,#43301f)}

/* перелистнутые листы: лежат слева, как в настоящей тетради */
.vc-dn-flipper{position:absolute;inset:0;transform-origin:left center;transform-style:preserve-3d;
  transform:translateZ(${LEAF_Z}px)}
.vc-dn-flipper > div{position:absolute;inset:0;backface-visibility:hidden}
.vc-dn-flipper > .vc-dn-back{transform:rotateY(180deg);background:#f3f0e2;border-radius:8px 3px 3px 8px;
  box-shadow:inset -10px 0 14px -10px rgba(0,0,0,.35)}
.vc-dn-back .vc-dn-lines{opacity:.7}
/* лист лежит под обложкой и открывается/закрывается вместе с ней */
.vc-dn-leaf{transform:translateZ(2px) rotateY(0deg);transition:transform 1s ease-in-out}
.vc-dn-book.vc-dn-open .vc-dn-leaf{transform:translateZ(2px) rotateY(${LEAF_ANGLE}deg)}

.vc-dn-hand{position:absolute;left:0;top:0;width:300px;height:300px;pointer-events:none;will-change:transform;z-index:5}
.vc-dn-wob{width:300px;height:300px;transform-origin:${TIP_X}px ${TIP_Y}px;transition:transform .09s linear}

.vc-dn-close{display:none;position:absolute;left:50%;bottom:5vh;transform:translateX(-50%);pointer-events:auto;cursor:pointer;
  padding:12px 28px;border:2px solid #3a2210;border-radius:12px;color:#fff;font:700 16px sans-serif;
  background:linear-gradient(180deg,#a8743f,#6b4220 60%,#4d2e14);box-shadow:0 4px 0 #2b1809,0 8px 16px rgba(0,0,0,.4)}
.vc-dn-close:hover{filter:brightness(1.12)}
.vc-dn-close:active{transform:translateX(-50%) translateY(3px);box-shadow:0 1px 0 #2b1809}
.vc-dn-viewing .vc-dn-close{display:block}
/* режим просмотра: фон нельзя нажимать */
.vc-dn-block{pointer-events:auto}

.vc-dn-toast{position:fixed;left:50%;bottom:80px;z-index:100002;pointer-events:none;padding:10px 20px;
  border:2px solid #3a2210;border-radius:10px;color:#fff;font:600 14px sans-serif;opacity:0;
  background:linear-gradient(180deg,#a8743f,#5a3519);box-shadow:0 4px 0 #2b1809,0 8px 16px rgba(0,0,0,.4)}

/* эффект "всё в говне" */
.vc-dn-fx{position:fixed;inset:0;z-index:100001;pointer-events:none;overflow:hidden}
.vc-dn-fx-strip{position:absolute;top:0;will-change:transform,opacity;background-repeat:no-repeat}
.vc-dn-fx-row{position:absolute;left:0;width:100%;background-repeat:no-repeat;will-change:clip-path}
.vc-dn-fx-hand{position:absolute;left:0;top:0;width:300px;height:300px;transform-origin:70px 70px;will-change:transform}
`;

/* ───────────────────────── рука с ручкой и рука с салфеткой ───────────────────────── */
// Руки рисуются кодом: тело пальца строится по сплайну, поверх объём (тени и блики),
// складки на суставах, ногти, сухожилия и вены на кисти, рукав с манжетой и мягкая тень на бумаге.
// SVG собираются один раз и кэшируются.

type Pt = [number, number];
interface Seg { x: number; y: number; tx: number; ty: number; nx: number; ny: number; w: number; }
interface NailOpts { w?: number; l?: number; back?: number; side?: number; rot?: number; }
interface FOpts { joints?: number[]; nail?: NailOpts; }
const f1 = (n: number) => Math.round(n * 10) / 10;

function spline(pts: Pt[], n: number) {
    const P = [pts[0], ...pts, pts[pts.length - 1]];
    const out: Pt[] = [], idx: number[] = [];
    for (let i = 1; i < P.length - 2; i++) {
        const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
        for (let j = 0; j < n; j++) {
            const t = j / n, t2 = t * t, t3 = t2 * t;
            out.push([
                0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
                0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            ]);
            idx.push(i - 1 + t);
        }
    }
    out.push(pts[pts.length - 1]);
    idx.push(pts.length - 1);
    return { p: out, u: idx };
}

// осевая линия + ширины -> набор точек с нормалями
function strip(pts: Pt[], widths: number[], n = 14): Seg[] {
    const s = spline(pts, n);
    const res: Seg[] = s.p.map((p, k) => {
        const a = s.p[Math.max(0, k - 1)], b = s.p[Math.min(s.p.length - 1, k + 1)];
        let tx = b[0] - a[0], ty = b[1] - a[1];
        const l = Math.hypot(tx, ty) || 1;
        tx /= l; ty /= l;
        const u = s.u[k], i = Math.min(widths.length - 2, Math.floor(u)), f = u - i;
        const e = f * f * (3 - 2 * f);
        const w = widths[i] * (1 - e) + widths[i + 1] * e;
        return { x: p[0], y: p[1], tx, ty, nx: -ty, ny: tx, w };
    });
    return res;
}

function outlinePath(S: Seg[], capEnd = true, capStart = true) {
    const pt = (q: Seg, o: number) => `${f1(q.x + q.nx * o * q.w / 2)},${f1(q.y + q.ny * o * q.w / 2)}`;
    let d = "M" + S.map(q => pt(q, 1)).join("L");
    const e = S[S.length - 1], r = e.w / 2;
    if (capEnd) for (let k = 1; k < 10; k++) { const a = Math.PI * k / 10; d += `L${f1(e.x + r * (e.nx * Math.cos(a) + e.tx * Math.sin(a)))},${f1(e.y + r * (e.ny * Math.cos(a) + e.ty * Math.sin(a)))}`; }
    d += "L" + S.slice().reverse().map(q => pt(q, -1)).join("L");
    const s0 = S[0], r0 = s0.w / 2;
    if (capStart) for (let k = 1; k < 10; k++) { const a = Math.PI * k / 10; d += `L${f1(s0.x + r0 * (-s0.nx * Math.cos(a) - s0.tx * Math.sin(a)))},${f1(s0.y + r0 * (-s0.ny * Math.cos(a) - s0.ty * Math.sin(a)))}`; }
    return d + "Z";
}

function bandPath(S: Seg[], o1: number, o2: number) {
    const pt = (q: Seg, o: number) => `${f1(q.x + q.nx * o * q.w / 2)},${f1(q.y + q.ny * o * q.w / 2)}`;
    return "M" + S.map(q => pt(q, o1)).join("L") + "L" + S.slice().reverse().map(q => pt(q, o2)).join("L") + "Z";
}

let uid = 0;
const nid = (p: string) => `${p}${uid++}`;

// палец: объём, блики, складки, ноготь
function finger(pre: string, pts: Pt[], widths: number[], o: FOpts = {}) {
    const S = strip(pts, widths);
    const d = outlinePath(S);
    const id = nid(pre);
    const last = S[S.length - 1];
    let g = `<clipPath id="${id}"><path d="${d}"/></clipPath>`;
    g += `<path d="${d}" fill="url(#${pre}skin)"/>`;
    g += `<g clip-path="url(#${id})">`;
    g += `<path d="${bandPath(S, -1.25, -0.2)}" fill="#a8664a" opacity=".5" filter="url(#${pre}b3)"/>`;
    g += `<path d="${bandPath(S, 0.1, 0.62)}" fill="#fff0e0" opacity=".55" filter="url(#${pre}b2)"/>`;
    g += `<path d="${bandPath(S, 0.15, 0.3)}" fill="#fff" opacity=".22" filter="url(#${pre}b1)"/>`;
    // сгибы
    for (const j of (o.joints || [])) {
        const k = Math.round(j * 14), q = S[Math.min(S.length - 1, k)];
        for (const [off, len, op] of [[-3, .78, .5], [0, .9, .6], [3.4, .62, .4]]) {
            const cx = q.x + q.tx * off, cy = q.y + q.ty * off, h = q.w * len / 2;
            g += `<path d="M${f1(cx + q.nx * h)},${f1(cy + q.ny * h)}Q${f1(cx - q.tx * 2.2)},${f1(cy - q.ty * 2.2)} ${f1(cx - q.nx * h)},${f1(cy - q.ny * h)}" stroke="#9a5f43" stroke-width="${off === 0 ? 1.1 : .8}" fill="none" opacity="${op}" stroke-linecap="round"/>`;
        }
    }
    g += `</g>`;
    g += `<path d="${d}" fill="none" stroke="#8d5a40" stroke-width="1.1" stroke-linejoin="round" opacity=".85"/>`;
    if (o.nail) g += nail(pre, last, o.nail);
    return g;
}

function nail(pre: string, q: Seg, o: NailOpts) {
    const w = q.w * (o.w || .66), l = q.w * (o.l || .92);
    const cx = q.x - q.tx * (q.w * (o.back ?? .3)) + q.nx * (o.side || 0) * q.w, cy = q.y - q.ty * (q.w * (o.back ?? .3)) + q.ny * (o.side || 0) * q.w;
    const ang = Math.atan2(q.ty, q.tx) * 180 / Math.PI;
    const r = w * .42;
    return `<g transform="translate(${f1(cx)} ${f1(cy)}) rotate(${f1(ang + (o.rot || 0))})">`
        + `<rect x="${f1(-l / 2)}" y="${f1(-w / 2)}" width="${f1(l)}" height="${f1(w)}" rx="${f1(r)}" fill="url(#${pre}nail)" stroke="#c88f78" stroke-width=".9"/>`
        + `<path d="M${f1(l / 2 - l * .22)},${f1(-w / 2 + 1.2)}Q${f1(l / 2 - 1)},0 ${f1(l / 2 - l * .22)},${f1(w / 2 - 1.2)}" stroke="#fff" stroke-width="1.6" fill="none" opacity=".7" stroke-linecap="round"/>`
        + `<ellipse cx="${f1(-l * .08)}" cy="${f1(-w * .2)}" rx="${f1(l * .22)}" ry="${f1(w * .12)}" fill="#fff" opacity=".55" transform="rotate(-12)"/>`
        + `<path d="M${f1(-l / 2 + 1)},${f1(-w / 2 + 1)}Q${f1(-l / 2 - 2.5)},0 ${f1(-l / 2 + 1)},${f1(w / 2 - 1)}" stroke="#b6755c" stroke-width="1.4" fill="none" opacity=".55"/>`
        + `</g>`;
}

function defs(pre: string) {
    return `<defs>
<linearGradient id="${pre}skin" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f0c5a4"/><stop offset="1" stop-color="#deaa84"/></linearGradient>
<linearGradient id="${pre}nail" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9df"/><stop offset="1" stop-color="#f3bfae"/></linearGradient>
<linearGradient id="${pre}cloth" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a3b45"/><stop offset=".45" stop-color="#2a2b33"/><stop offset="1" stop-color="#17171c"/></linearGradient>
<linearGradient id="${pre}rib" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#34353e"/><stop offset=".5" stop-color="#24252c"/><stop offset="1" stop-color="#121216"/></linearGradient>
<filter id="${pre}b1" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1"/></filter>
<filter id="${pre}b2" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="${pre}b3" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.2"/></filter>
<filter id="${pre}b6" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="${pre}sh" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .38 0"/></filter>
</defs>`;
}

// тыльная сторона кисти + рукав. Координаты: пальцы смотрят вверх, кончик ручки в (0,0)
function backOfHand(pre: string) {
    const d = "M44,196C36,176 40,160 56,155C80,150 118,156 148,168C162,176 164,196 160,224C156,262 148,300 144,352L62,352C60,310 52,276 40,240C36,226 40,210 44,196Z";
    const id = nid(pre);
    let g = `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="url(#${pre}skin)"/>`;
    g += `<g clip-path="url(#${id})">`;
    g += `<path d="${d}" fill="none" stroke="#a8664a" stroke-width="16" opacity=".5" filter="url(#${pre}b3)"/>`;
    g += `<ellipse cx="92" cy="226" rx="34" ry="62" fill="#fff0e0" opacity=".45" filter="url(#${pre}b6)"/>`;
    // сухожилия
    for (const [x1, y1, x2, y2] of [[56, 168, 78, 345], [88, 163, 94, 345], [120, 170, 110, 345], [148, 184, 128, 345]]) {
        g += `<path d="M${x1},${y1}Q${(x1 + x2) / 2 + 3},${(y1 + y2) / 2} ${x2},${y2}" stroke="#a9694b" stroke-width="3.2" fill="none" opacity=".28" filter="url(#${pre}b1)"/>`;
        g += `<path d="M${x1 + 4},${y1 + 4}Q${(x1 + x2) / 2 + 7},${(y1 + y2) / 2} ${x2 + 4},${y2}" stroke="#fff3e6" stroke-width="2.6" fill="none" opacity=".35" filter="url(#${pre}b1)"/>`;
    }
    // вены
    g += `<path d="M104,300C100,270 96,250 104,222C110,204 118,196 126,186" stroke="#6f8aa8" stroke-width="4.2" fill="none" opacity=".26" filter="url(#${pre}b2)" stroke-linecap="round"/>`;
    g += `<path d="M88,310C86,288 80,270 82,248" stroke="#6f8aa8" stroke-width="3" fill="none" opacity=".2" filter="url(#${pre}b2)" stroke-linecap="round"/>`;
    // костяшки
    for (const [x, y, r] of [[55, 170, 11], [88, 164, 12], [121, 171, 11], [148, 184, 9]]) {
        g += `<ellipse cx="${x}" cy="${y + 4}" rx="${r}" ry="${r * .75}" fill="#fff0e0" opacity=".32" filter="url(#${pre}b2)"/>`;
        g += `<path d="M${x - r * .8},${y + 13}Q${x},${y + 8} ${x + r * .8},${y + 13}" stroke="#9a5f43" stroke-width=".9" fill="none" opacity=".4"/>`;
    }
    // родинки/веснушки
    for (const [x, y] of [[100, 250], [82, 214], [118, 232]]) g += `<circle cx="${x}" cy="${y}" r="1.1" fill="#9c6a4c" opacity=".45"/>`;
    g += `</g><path d="${d}" fill="none" stroke="#8d5a40" stroke-width="1.1" opacity=".7"/>`;
    return g;
}

function sleeve(pre: string) {
    const body = "M40,372Q101,392 162,372L214,1700L-14,1700Z";
    let g = `<path d="${body}" fill="url(#${pre}cloth)"/>`;
    // складки ткани
    const folds = [[70, 420, 52, 700, .22], [96, 430, 96, 760, .16], [126, 410, 150, 740, .12], [60, 760, 36, 1100, .14], [110, 800, 126, 1200, .12]];
    for (const [x1, y1, x2, y2, op] of folds) g += `<path d="M${x1},${y1}Q${(x1 + x2) / 2 + 10},${(y1 + y2) / 2} ${x2},${y2}" stroke="#7d7f90" stroke-width="7" fill="none" opacity="${op}" filter="url(#${pre}b3)" stroke-linecap="round"/>`;
    g += `<path d="M58,420Q100,440 146,420" stroke="#000" stroke-width="10" fill="none" opacity=".25" filter="url(#${pre}b3)"/>`;
    g += `<path d="M62,470Q100,486 152,466" stroke="#000" stroke-width="8" fill="none" opacity=".18" filter="url(#${pre}b3)"/>`;
    // манжета-резинка
    const cuff = "M54,336Q101,350 150,336Q158,364 160,392Q101,408 42,392Q46,364 54,336Z";
    g += `<path d="${cuff}" fill="url(#${pre}rib)"/>`;
    for (let i = 0; i < 26; i++) {
        const t = i / 25, x = 54 + t * 96;
        g += `<path d="M${f1(x)},${f1(342 + 12 * Math.sin(t * Math.PI) * .6)}L${f1(x + 2 - t * 5)},${f1(398 - 6 * Math.sin(t * Math.PI))}" stroke="#000" stroke-width="1.2" opacity=".28"/>`;
    }
    g += `<path d="M54,336Q101,350 150,336" fill="none" stroke="#000" stroke-width="2" opacity=".4"/>`;
    g += `<path d="M56,341Q101,355 149,341" fill="none" stroke="#8b8da0" stroke-width="1.2" opacity=".25"/>`;
    // тень от манжеты на кожу
    g += `<path d="M62,334Q102,346 142,334" fill="none" stroke="#000" stroke-width="7" opacity=".2" filter="url(#${pre}b2)" transform="translate(0,-6)"/>`;
    return g;
}

function pen(pre: string) {
    // вертикально от кончика (0,0) вниз, потом поворот
    let g = "";
    g += `<g>`;
    // барабан
    g += `<path d="M-5.2,34L5.2,34L5.6,205Q0,212 -5.6,205Z" fill="url(#${pre}penb)" stroke="#0e1f5a" stroke-width=".8"/>`;
    // конус
    g += `<path d="M-1.6,7L1.6,7L5.2,36L-5.2,36Z" fill="url(#${pre}penb)" stroke="#0e1f5a" stroke-width=".8"/>`;
    // металлический носик
    g += `<path d="M-1.7,5L1.7,5L2.4,10L-2.4,10Z" fill="url(#${pre}metal)"/>`;
    g += `<path d="M-1.6,5.2Q0,-1.2 1.6,5.2Z" fill="#cfd3dc" stroke="#6a6f7a" stroke-width=".5"/>`;
    g += `<circle cx="0" cy=".6" r=".9" fill="#101a50"/>`;
    // резиновая накладка
    g += `<path d="M-5.3,38L5.3,38L5.5,98L-5.5,98Z" fill="#17181d"/>`;
    for (let y = 44; y < 96; y += 5) g += `<path d="M-5.4,${y}L5.4,${y}" stroke="#3a3c46" stroke-width=".9"/>`;
    g += `<rect x="-5.7" y="96" width="11.4" height="3.2" fill="url(#${pre}metal)"/>`;
    // блик
    g += `<path d="M-2.6,100L-2.2,200" stroke="#b9ccff" stroke-width="1.5" opacity=".7" stroke-linecap="round"/>`;
    g += `<path d="M2.6,100L3,200" stroke="#000" stroke-width="1.6" opacity=".22" stroke-linecap="round"/>`;
    // клипса
    g += `<path d="M4.4,150L8.2,150L8.2,200L4.4,196Z" fill="url(#${pre}metal)" stroke="#6a6f7a" stroke-width=".5"/>`;
    g += `<circle cx="6.3" cy="152" r="2" fill="#dfe3ea" stroke="#6a6f7a" stroke-width=".5"/>`;
    g += `</g>`;
    return g;
}

function penDefs(pre: string) {
    return `<linearGradient id="${pre}penb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3b62d6"/><stop offset=".5" stop-color="#1f3fa8"/><stop offset="1" stop-color="#101f66"/></linearGradient>
<linearGradient id="${pre}metal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f4f6fa"/><stop offset=".5" stop-color="#9aa0ac"/><stop offset="1" stop-color="#d9dde5"/></linearGradient>`;
}

const HAND_ROT = -40, HAND_SCALE = .85;

function penHand() {
    const p = "ph";
    let inner = "";
    // кисть сдвинута вдоль ручки, чтобы был виден кончик
    inner += `<g transform="translate(8.6 26.6)">`;
    inner += sleeve(p);
    inner += backOfHand(p);
    // безымянный и мизинец (подогнуты)
    inner += finger(p, [[149, 190], [151, 166], [145, 154]], [25, 24, 22], { joints: [.95] });
    inner += finger(p, [[121, 178], [123, 152], [116, 138]], [27, 26, 24], { joints: [.95] });
    // средний, подпирает ручку снизу
    inner += finger(p, [[88, 170], [82, 118], [64, 88], [46, 74]], [29, 28, 26, 23], { joints: [1, 2], nail: { w: .6, l: .8, back: .25 } });
    inner += `</g>`;
    // ручка
    inner += `<g transform="rotate(-18)">${pen(p)}</g>`;
    inner += `<g transform="translate(8.6 26.6)">`;
    // большой палец прижимает ручку слева
    inner += finger(p, [[62, 306], [28, 246], [14, 186], [32, 128]], [38, 32, 27, 23], { joints: [1.1, 2.2], nail: { w: .62, l: .85, back: .3, side: -.12 } });
    // указательный сверху ручки
    inner += finger(p, [[56, 178], [46, 116], [34, 78], [24, 48]], [28, 26, 24, 21], { joints: [1, 2], nail: {} });
    inner += `</g>`;
    // конец ручки лежит поверх тыла кисти, у основания указательного
    return `<svg viewBox="0 0 300 300" width="300" height="300" style="overflow:visible" xmlns="http://www.w3.org/2000/svg">
${defs(p)}<defs>${penDefs(p)}<g id="${p}all">${inner}</g></defs>
<g transform="translate(${TIP_X + 9} ${TIP_Y + 12}) rotate(${HAND_ROT}) scale(${HAND_SCALE})" filter="url(#${p}sh)"><use href="#${p}all"/></g>
<g transform="translate(${TIP_X} ${TIP_Y}) rotate(${HAND_ROT}) scale(${HAND_SCALE})"><use href="#${p}all"/></g>
</svg>`;
}

const WAD_X = 92, WAD_Y = 56;
function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function wad(pre: string) {
    const R = rng(11), cx = WAD_X, cy = WAD_Y, n = 18;
    const out: Pt[] = [], inn: Pt[] = [];
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, r = 44 + R() * 17;
        out.push([cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * .96]);
        const a2 = ((i + .5) / n) * Math.PI * 2, r2 = 17 + R() * 17;
        inn.push([cx + Math.cos(a2) * r2 + (R() - .5) * 8, cy + Math.sin(a2) * r2 + (R() - .5) * 8]);
    }
    const P = (q: Pt) => `${f1(q[0])},${f1(q[1])}`;
    const outline = "M" + out.map(P).join("L") + "Z";
    let g = `<path d="${outline}" fill="#000" opacity=".28" filter="url(#${pre}b3)" transform="translate(5 8)"/>`;
    g += `<path d="${outline}" fill="#f4f5f8" stroke="#c3c7d1" stroke-width="1.2" stroke-linejoin="round"/>`;
    const id = nid(pre);
    g += `<clipPath id="${id}"><path d="${outline}"/></clipPath><g clip-path="url(#${id})">`;
    const shade = (x: number, y: number, jitter: number) => {
        // свет слева-сверху
        const lx = (x - cx), ly = (y - cy);
        const k = 0.5 + 0.5 * (-(lx + ly) / (Math.hypot(lx, ly) * 1.4142 || 1));
        const v = Math.round(214 + 40 * k + (R() - .5) * jitter);
        return `rgb(${Math.min(255, v)},${Math.min(255, v + 1)},${Math.min(255, v + 5)})`;
    };
    for (let i = 0; i < n; i++) {
        const o1 = out[i], o2 = out[(i + 1) % n], i1 = inn[i], i0 = inn[(i + n - 1) % n];
        const tris = [[o1, o2, i1], [i0, o1, i1]];
        for (const t of tris) {
            const mx = (t[0][0] + t[1][0] + t[2][0]) / 3, my = (t[0][1] + t[1][1] + t[2][1]) / 3;
            g += `<path d="M${P(t[0])}L${P(t[1])}L${P(t[2])}Z" fill="${shade(mx, my, 26)}" stroke="#b9bdc8" stroke-width=".7" stroke-opacity=".75" stroke-linejoin="round"/>`;
        }
    }
    g += `<path d="M${inn.map(P).join("L")}Z" fill="#fbfbfd" stroke="#c3c7d1" stroke-width=".7"/>`;
    // мятые складки поверх
    for (let k = 0; k < 7; k++) {
        const a = R() * 6.28, r1 = 6 + R() * 18, r2 = 30 + R() * 22, bend = (R() - .5) * 26;
        const x1 = cx + Math.cos(a) * r1, y1 = cy + Math.sin(a) * r1, x2 = cx + Math.cos(a + .5) * r2, y2 = cy + Math.sin(a + .5) * r2;
        g += `<path d="M${f1(x1)},${f1(y1)}Q${f1((x1 + x2) / 2 + bend)},${f1((y1 + y2) / 2 - bend)} ${f1(x2)},${f1(y2)}" stroke="#aeb3bf" stroke-width="1.1" fill="none" opacity=".7" stroke-linecap="round"/>`;
    }
    g += `<path d="${outline}" fill="none" stroke="#8f95a5" stroke-width="10" opacity=".28" filter="url(#${pre}b3)"/>`;
    g += `</g>`;
    // пятна рисуются отдельно (поверх комка, под пальцами), их проявляют анимацией
    const sid = nid(pre);
    let st = `<clipPath id="${sid}"><path d="${outline}"/></clipPath><g class="vc-dn-stain" opacity="0" clip-path="url(#${sid})">`;
    for (const [x, y, rx, ry, r] of [[cx - 22, cy - 10, 26, 16, 20], [cx + 14, cy + 6, 24, 14, -10], [cx - 34, cy + 16, 18, 10, 30], [cx + 20, cy - 30, 16, 10, 0], [cx - 4, cy + 30, 22, 9, 8]]) {
        st += `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" transform="rotate(${r} ${x} ${y})" fill="#6b3f17" opacity=".78" filter="url(#${pre}b2)"/>`;
        st += `<ellipse cx="${x}" cy="${y}" rx="${rx * .6}" ry="${ry * .6}" transform="rotate(${r} ${x} ${y})" fill="#4a290d" opacity=".7" filter="url(#${pre}b1)"/>`;
    }
    st += `</g>`;
    return { body: g, stain: st };
}

const NAP_PIVOT = 70;
function napkinHand() {
    const p = "th";
    const wadDefs = `<radialGradient id="${p}wad" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eef0f4"/><stop offset="1" stop-color="#d4d7df"/></radialGradient>`;
    const w = wad(p);
    let A = sleeve(p) + backOfHand(p) + w.body;
    let B = "";
    B += finger(p, [[149, 190], [152, 154], [150, 122]], [25, 24, 21], { joints: [.95], nail: { w: .62, l: .8, back: .28 } });
    B += finger(p, [[121, 178], [122, 132], [120, 94]], [27, 26, 23], { joints: [.95], nail: { w: .62, l: .8, back: .28 } });
    B += finger(p, [[88, 170], [86, 118], [84, 78]], [29, 28, 24], { joints: [.95], nail: { w: .62, l: .8, back: .28 } });
    B += finger(p, [[56, 178], [50, 126], [46, 86]], [28, 27, 23], { joints: [.95], nail: { w: .62, l: .8, back: .28 } });
    B += finger(p, [[62, 306], [28, 246], [8, 186], [16, 130], [34, 94]], [38, 32, 27, 24, 21], { joints: [1.1, 2.3], nail: { w: .62, l: .85, back: .3, side: -.1 } });
    const T = `rotate(${HAND_ROT}) scale(${HAND_SCALE}) translate(${-WAD_X} ${-WAD_Y})`;
    return `<svg viewBox="0 0 300 300" width="300" height="300" style="overflow:visible" xmlns="http://www.w3.org/2000/svg">
${defs(p)}<defs>${wadDefs}<g id="${p}A">${A}</g><g id="${p}B">${B}</g></defs>
<g transform="translate(${NAP_PIVOT + 9} ${NAP_PIVOT + 12}) ${T}" filter="url(#${p}sh)"><use href="#${p}A"/><use href="#${p}B"/></g>
<g transform="translate(${NAP_PIVOT} ${NAP_PIVOT}) ${T}"><use href="#${p}A"/>${w.stain}<use href="#${p}B"/></g>
</svg>`;
}

const getPenHandSvg = () => penHandSvg ||= penHand();
const getNapkinHandSvg = () => napkinHandSvg ||= napkinHand();

/* ───────────────────────── утилиты ───────────────────────── */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) {
    const e = document.createElement(tag);
    e.className = cls;
    return e;
}

// Приводит ник к обычным буквам: 𝓕𝓪𝓷𝓬𝔂 / ｆｕｌｌｗｉｄｔｈ → обычный текст, эмодзи и мусор убираются,
// чтобы в тетради всё было одним шрифтом.
function cleanName(raw: string) {
    return (raw || "")
        .normalize("NFKC")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[\p{Extended_Pictographic}\p{Cf}\p{Cc}\uFE0E\uFE0F]/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

function displayName(user: User) {
    const base = cleanName((user as any).globalName) || cleanName(user.username) || "???";
    const chars = Array.from(base);
    return chars.length > MAX_NAME ? chars.slice(0, MAX_NAME - 1).join("") + "…" : base;
}

// собственный тост, чтобы не зависеть от версии Equicord/Vencord
function showToast(message: string) {
    const t = el("div", "vc-dn-toast");
    t.textContent = message;
    document.body.appendChild(t);
    t.animate(
        [{ transform: "translate(-50%, 20px)", opacity: 0 }, { transform: "translate(-50%, 0)", opacity: 1 }],
        { duration: 200, fill: "forwards" }
    );
    setTimeout(() => {
        const a = t.animate([{ transform: "translate(-50%, 0)", opacity: 1 }, { transform: "translate(-50%, 0)", opacity: 0 }], { duration: 250, fill: "forwards" });
        a.onfinish = () => t.remove();
    }, 2500);
}

function makeLine(name: string) {
    const line = el("div", "vc-dn-line");
    const text = el("span", "");
    const caret = el("span", "vc-dn-caret");
    text.textContent = name;
    line.append(text, caret);
    return { line, text, caret };
}

function makeBack() {
    const back = el("div", "vc-dn-back");
    back.append(el("div", "vc-dn-margin"), el("div", "vc-dn-lines"));
    return back;
}

function updatePageNo(u: Ui) {
    u.pageNo.textContent = `стр. ${state.page}`;
}

// позиция кончика ручки читается из DOM один раз на строку, дальше считаем ширину текста на canvas (без reflow)
function tipPoint(u: Ui, caret: HTMLElement) {
    const r = caret.getBoundingClientRect();
    const s = u.stage.getBoundingClientRect();
    return { x: r.left - s.left + 1, y: r.bottom - s.top };
}

function textWidth(s: string) {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d")!;
    measureCtx.font = `19px ${FONT_STACK}`;
    return measureCtx.measureText(s).width;
}

function awayPoint(u: Ui) {
    const s = u.stage.getBoundingClientRect();
    return { x: window.innerWidth - s.left + 140, y: window.innerHeight - s.top + 140 };
}

function placeHand(u: Ui, x: number, y: number, ms: number, ease = "linear") {
    u.hand.style.transition = `transform ${ms}ms ${ease}`;
    u.hand.style.transform = `translate(${x - TIP_X}px, ${y - TIP_Y}px)`;
}

/* ───────────────────────── тетрадь ───────────────────────── */

async function openNotebook(block = false): Promise<Ui> {
    if (ui) {
        if (block) ui.root.classList.add("vc-dn-block");
        return ui;
    }

    const lines = maxLines();
    const root = el("div", "vc-dn-root");
    if (block) root.classList.add("vc-dn-block");
    // в режиме просмотра заодно блокируем ПКМ по фону
    root.addEventListener("contextmenu", e => {
        if (root.classList.contains("vc-dn-block")) e.preventDefault();
    });
    root.style.setProperty("--vc-dn-lines", String(lines));
    root.style.setProperty("--vc-dn-h", `${lines * LINE_H + 88}px`);
    root.innerHTML = `
      <div class="vc-dn-dim"></div>
      <div class="vc-dn-stage">
        <div class="vc-dn-book">
          <div class="vc-dn-page">
            <div class="vc-dn-margin"></div>
            <div class="vc-dn-lines"></div>
            <div class="vc-dn-pageno"></div>
          </div>
          <div class="vc-dn-cover">
            <div class="vc-dn-face vc-dn-front">
              <div class="vc-dn-title">ТЕТРАДЬ<br>ПОНОСА</div>
              <div class="vc-dn-emoji">💩</div>
            </div>
            <div class="vc-dn-face vc-dn-inside"></div>
          </div>
        </div>
        <div class="vc-dn-hand"><div class="vc-dn-wob">${getPenHandSvg()}</div></div>
      </div>
      <button class="vc-dn-close" type="button">Закрыть тетрадь</button>`;
    document.body.appendChild(root);

    const q = (s: string) => root.querySelector(s) as HTMLElement;
    const u: Ui = {
        root,
        stage: q(".vc-dn-stage"),
        book: q(".vc-dn-book"),
        page: q(".vc-dn-page"),
        lines: q(".vc-dn-lines"),
        pageNo: q(".vc-dn-pageno"),
        cover: q(".vc-dn-cover"),
        hand: q(".vc-dn-hand"),
        wob: q(".vc-dn-wob"),
        closeBtn: q(".vc-dn-close"),
        handAway: true
    };
    ui = u;
    u.closeBtn.addEventListener("click", requestClose);

    for (const e of state.entries) u.lines.appendChild(makeLine(e.name).line);
    updatePageNo(u);

    // уже перелистанные ранее листы лежат слева
    if (state.page > 1) {
        const leaf = el("div", "vc-dn-flipper vc-dn-leaf");
        leaf.append(makeBack());
        u.book.insertBefore(leaf, u.cover);
    }

    const away = awayPoint(u);
    placeHand(u, away.x, away.y, 0);

    // тетрадь достают
    void root.offsetWidth;
    root.classList.add("vc-dn-on");
    u.book.classList.add("vc-dn-in");
    await wait(950);
    // открывают обложку
    u.book.classList.add("vc-dn-open");
    await wait(1100);
    return u;
}

async function writeName(u: Ui, name: string) {
    const { line, text, caret } = makeLine("");
    u.lines.appendChild(line);

    const start = tipPoint(u, caret); // единственное чтение layout на строку
    if (u.handAway) {
        placeHand(u, start.x, start.y, 700, "cubic-bezier(.2,.8,.2,1)");
        u.handAway = false;
        await wait(750);
    } else {
        placeHand(u, start.x, start.y, 350, "ease-in-out");
        await wait(380);
    }

    let acc = "";
    for (const ch of Array.from(name)) {
        acc += ch;
        text.textContent = acc;
        const x = start.x + textWidth(acc);
        placeHand(u, x + (Math.random() * 2 - 1), start.y + (Math.random() * 3 - 1.5), 90);
        u.wob.style.transform = `rotate(${Math.random() * 5 - 2.5}deg)`;
        await wait(writeDelay() + Math.random() * 40);
    }

    // поднимает ручку
    u.wob.style.transform = "rotate(0deg)";
    const endX = start.x + textWidth(acc);
    placeHand(u, endX + 28, start.y - 24, 300, "ease-out");
    await wait(350);
}

async function flipPage(u: Ui) {
    // рука убирается
    const away = awayPoint(u);
    placeHand(u, away.x, away.y, 500, "ease-in");
    u.handAway = true;
    await wait(450);

    // копия страницы переворачивается; снизу уже чистая
    const flipper = el("div", "vc-dn-flipper");
    const front = u.page.cloneNode(true) as HTMLElement;
    flipper.append(front, makeBack());
    u.book.insertBefore(flipper, u.cover);

    // старые записи удаляются
    u.lines.textContent = "";
    state.entries = [];
    state.page++;
    updatePageNo(u);
    void saveState();

    const anim = flipper.animate(
        [
            { transform: `translateZ(${LEAF_Z}px) rotateY(0deg)` },
            { transform: `translateZ(${LEAF_Z}px) rotateY(${LEAF_ANGLE}deg)` }
        ],
        { duration: 1000, easing: "ease-in-out", fill: "forwards" }
    );
    await anim.finished;

    // лист остаётся лежать слева (как в настоящей тетради), старые листы под ним убираем
    flipper.style.transition = "none"; // чтобы лист не «переигрывал» анимацию при смене класса
    flipper.classList.add("vc-dn-leaf");
    front.remove();
    anim.cancel();
    u.book.querySelectorAll(".vc-dn-leaf").forEach(l => { if (l !== flipper) l.remove(); });
    void flipper.offsetWidth;
    flipper.style.transition = "";
}

async function closeNotebook() {
    if (!ui || pending > 0 || viewing) return;
    const u = ui;

    const away = awayPoint(u);
    placeHand(u, away.x, away.y, 500, "ease-in");
    u.handAway = true;
    await wait(550);

    u.book.classList.remove("vc-dn-open"); // лист слева прячется, обложка закрывается
    await wait(1050);
    u.book.classList.remove("vc-dn-in"); // убирает тетрадь
    u.root.classList.remove("vc-dn-on");
    await wait(950);

    u.root.remove();
    if (ui === u) ui = null;
}

function requestClose() {
    viewing = false;
    ui?.root.classList.remove("vc-dn-viewing", "vc-dn-block");
    queue = queue.then(closeNotebook).catch(() => { });
}

/* ───────────────────────── эффект «весь экран в говне» ───────────────────────── */
// Один раз рисуем картинку на небольшом canvas, режем на плитки и двигаем только transform/opacity.
// После эффекта всё удаляется и память освобождается.

function drawPoop(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    ctx.fillStyle = "#4d2f14";
    ctx.fillRect(0, 0, w, h);

    const shades = ["91,58,26", "107,68,34", "62,36,16", "122,79,40", "74,44,18"];
    for (let i = 0; i < 60; i++) {
        const x = rnd(0, w), y = rnd(0, h), r = rnd(w * 0.05, w * 0.16);
        const c = shades[i % shades.length];
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        g.addColorStop(0, `rgba(${c},1)`);
        g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.fillStyle = "rgba(255,225,175,.16)";
    for (let i = 0; i < 40; i++) {
        ctx.beginPath();
        ctx.ellipse(rnd(0, w), rnd(0, h), rnd(6, 26), rnd(3, 12), rnd(0, Math.PI), 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 9; i++) {
        const size = rnd(h * 0.1, h * 0.22);
        ctx.save();
        ctx.translate(rnd(0, w), rnd(0, h));
        ctx.rotate(rnd(-0.8, 0.8));
        ctx.font = `${Math.round(size)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText("💩", 0, 0);
        ctx.restore();
    }
}

function makePoopTexture(W: number, H: number) {
    const scale = Math.min(0.6, 1400 / W);
    const mw = Math.ceil(W * scale), mh = Math.ceil(H * scale);
    const master = document.createElement("canvas");
    master.width = mw;
    master.height = mh;
    drawPoop(master.getContext("2d")!, mw, mh);
    const url = master.toDataURL("image/jpeg", 0.85);
    master.width = 0; // освобождаем память
    return `url(${url})`;
}

// рука с ручкой уходит за экран (в ту же сторону, откуда приходит рука с салфеткой)
async function retractHand(u: Ui) {
    const away = awayPoint(u);
    u.wob.style.transform = "rotate(0deg)";
    placeHand(u, away.x, away.y, 600, "ease-in");
    u.handAway = true;
    await wait(650);
}

async function poopEffect() {
    const W = window.innerWidth, H = window.innerHeight;
    const root = el("div", "vc-dn-fx");
    document.body.appendChild(root);
    fxRoot = root;

    try {
        const tex = makePoopTexture(W, H);

        /* 1. Говно течёт сверху: струи разной ширины, внизу у каждой круглая капля,
              они ползут с разной скоростью и сливаются в сплошную заливку */
        const strips: HTMLElement[] = [];
        let x = -30, flowEnd = 0;
        while (x < W) {
            const w = 56 + Math.random() * 96;
            const len = H + w + 60;
            const s = el("div", "vc-dn-fx-strip");
            s.style.left = `${x}px`;
            s.style.width = `${w}px`;
            s.style.height = `${len}px`;
            s.style.backgroundImage = `linear-gradient(90deg,rgba(255,224,170,.2),rgba(255,224,170,0) 30%,rgba(0,0,0,.28) 100%),${tex}`;
            s.style.backgroundSize = `100% 100%,${W}px ${H}px`;
            s.style.backgroundPosition = `0 0,${-x}px 0`;
            s.style.borderRadius = `0 0 50% 50% / 0 0 ${Math.round(w * 0.95)}px ${Math.round(w * 0.95)}px`;
            s.style.boxShadow = "inset 5px 0 9px -2px rgba(255,220,160,.3),inset -8px 0 13px -2px rgba(0,0,0,.45),0 10px 16px rgba(0,0,0,.42)";
            root.appendChild(s);

            const delay = Math.random() * 650, dur = 1100 + Math.random() * 1300;
            s.animate(
                [{ transform: `translateY(${-len}px)` }, { transform: "translateY(0)" }],
                { duration: dur, delay, easing: "cubic-bezier(.45,.05,.35,1)", fill: "both" }
            );
            flowEnd = Math.max(flowEnd, delay + dur);
            strips.push(s);
            x += w * (0.5 + Math.random() * 0.2);
        }
        await wait(flowEnd + 100);

        /* 2. Под потёками кладём ровную картинку, на ней потом и будем вытирать */
        const rows = 5;
        const rowEls: HTMLElement[] = [];
        for (let r = 0; r < rows; r++) {
            const top = Math.round((r * H) / rows), next = Math.round(((r + 1) * H) / rows);
            const row = el("div", "vc-dn-fx-row");
            row.style.top = `${top}px`;
            row.style.height = `${next - top + 1}px`;
            row.style.backgroundImage = tex;
            row.style.backgroundSize = `${W}px ${H}px`;
            row.style.backgroundPosition = `0 ${-top}px`;
            root.insertBefore(row, root.firstChild);
            rowEls.push(row);
        }
        for (const s of strips) s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, fill: "forwards" });
        await wait(500);
        for (const s of strips) s.remove();
        await wait(750); // даём полюбоваться

        /* 3. Та же рука возвращается, но уже с салфеткой, и вытирает змейкой */
        const hand = el("div", "vc-dn-fx-hand");
        hand.innerHTML = getNapkinHandSvg();
        root.appendChild(hand);
        const stain = hand.querySelector(".vc-dn-stain");

        const PV = 70;                                   // центр комка внутри SVG руки
        const sc = Math.max(0.6, H / rows / 100);
        const lead = 30 * sc;                            // насколько кромка чистоты впереди центра салфетки
        const M = lead + 90;                             // за краем экрана
        const cols = 8;
        const tEntry = 650, tWipe = 800, tGap = 110, tRow = tWipe + tGap;
        const D = tEntry + rows * tRow + 650;
        const rowY = (r: number) => ((r + 0.5) * H) / rows;
        const dirOf = (r: number) => (r % 2 === 0 ? -1 : 1); // первая строка справа налево: рука приходит оттуда же, куда ушла ручка
        const startX = (r: number) => (dirOf(r) < 0 ? W + M : -M);
        const endX = (r: number) => (dirOf(r) < 0 ? -M : W + M);

        const frames: { t: number; x: number; y: number; }[] = [{ t: 0, x: W + 240, y: H + 240 }];
        for (let r = 0; r < rows; r++) {
            const t0 = tEntry + r * tRow;
            for (let j = 0; j <= cols; j++) {
                frames.push({
                    t: t0 + (j * tWipe) / cols,
                    x: startX(r) + ((endX(r) - startX(r)) * j) / cols,
                    y: rowY(r) + (j % 2 ? -1 : 1) * H * 0.012
                });
            }
        }
        frames.push({ t: D, x: W + 240, y: H + 240 });

        hand.animate(
            frames.map(f => ({ offset: f.t / D, transform: `translate(${f.x - PV}px, ${f.y - PV}px) scale(${sc})` })),
            { duration: D, easing: "linear", fill: "forwards" }
        );

        // кромка чистоты едет за салфеткой
        rowEls.forEach((row, r) => {
            const dir = dirOf(r);
            const pos = (px: number) => (dir > 0 ? ((px + lead) / W) * 100 : ((W - (px - lead)) / W) * 100);
            const clip = (v: number) => (dir > 0 ? `inset(0 0 0 ${v}%)` : `inset(0 ${v}% 0 0)`);
            row.animate(
                [{ clipPath: clip(pos(startX(r))) }, { clipPath: clip(pos(endX(r))) }],
                { delay: tEntry + r * tRow, duration: tWipe, easing: "linear", fill: "both" }
            );
        });

        // салфетка постепенно становится бурой
        stain?.animate([{ opacity: 0 }, { opacity: 1 }], { delay: tEntry, duration: rows * tRow, easing: "ease-in", fill: "forwards" });

        await wait(D + 150);
    } finally {
        root.remove();
        if (fxRoot === root) fxRoot = null;
    }
}

/* ───────────────────────── задачи ───────────────────────── */

async function writeJob(user: User) {
    const name = displayName(user);
    const max = maxLines();

    // Полная страница считается уже «новой»: на ней можно писать и тех, кто на ней уже записан.
    // Пока страница не полна, повторно писать того же человека нельзя.
    if (state.entries.length < max && state.entries.some(e => e.id === user.id)) {
        showToast(`${name} уже записан на этой странице`);
        return;
    }

    clearTimeout(closeTimer);
    let u: Ui | undefined;
    try {
        u = await openNotebook(true); // пока пишем, фон нельзя нажимать

        // Страница полная и пишется очередное имя: только теперь открывается новая страница.
        if (state.entries.length >= max) await flipPage(u);

        await writeName(u, name);
        state.entries.push({ id: user.id, name });
        void saveState();

        // записал самого себя: рука с ручкой уходит, всё заливает, та же рука с салфеткой вытирает
        if (settings.store.selfPoopEffect && UserStore.getCurrentUser()?.id === user.id) {
            await retractHand(u);
            await poopEffect();
            closeDelay = 450; // после вытирания тетрадь сразу закрывается
        }
    } finally {
        // запись закончилась: фон снова можно нажимать (кроме режима просмотра)
        if (!viewing) u?.root.classList.remove("vc-dn-block");
    }
}

async function viewJob() {
    clearTimeout(closeTimer);
    const u = await openNotebook(true); // фон блокируется сразу, как начинает открываться
    viewing = true; // тетрадь остаётся открытой, пока не нажмёшь «Закрыть тетрадь»
    u.root.classList.add("vc-dn-viewing");
}

function scheduleClose() {
    clearTimeout(closeTimer);
    const delay = closeDelay;
    closeDelay = 1800;
    closeTimer = window.setTimeout(() => {
        queue = queue.then(closeNotebook).catch(() => { });
    }, delay);
}

function enqueueTask(fn: () => Promise<void>) {
    pending++;
    queue = queue
        .then(fn)
        .catch(e => { if (!destroyed) console.error("[DiarrheaNotebook]", e); })
        .finally(() => {
            pending--;
            if (!destroyed) scheduleClose();
        });
}

/* ───────────────────────── меню ───────────────────────── */

const brownLabel = (text: string) => (
    <span
        style={{
            display: "block",
            padding: "3px 10px",
            margin: "-2px 0",
            borderRadius: 6,
            color: "#fff",
            fontWeight: 600,
            background: "linear-gradient(135deg, #a8743f, #5a3519)",
            boxShadow: "inset 0 1px 0 rgba(255,255,255,.25)"
        }}
    >
        {text}
    </span>
);

const UserContext: NavContextMenuPatchCallback = (children, { user }: { user?: User; }) => {
    if (!user) return;

    const full = state.entries.length >= maxLines();
    const onPage = state.entries.some(e => e.id === user.id);
    // полная страница считается новой, поэтому записанного на ней можно писать снова
    const canWrite = !onPage || full;

    const items: any[] = [];
    if (canWrite) {
        items.push(
            <Menu.MenuItem
                key="write"
                id="vc-diarrhea-notebook"
                label={brownLabel("Написать в тетрадь поноса") as any}
                action={() => enqueueTask(() => writeJob(user))}
            />
        );
    }
    if (onPage) {
        items.push(
            <Menu.MenuItem
                key="view"
                id="vc-diarrhea-notebook-view"
                label={brownLabel("Просмотреть тетрадь") as any}
                action={() => enqueueTask(viewJob)}
            />
        );
    }

    children.push(<Menu.MenuGroup>{items}</Menu.MenuGroup>);
};

/* ───────────────────────── плагин ───────────────────────── */

export default definePlugin({
    name: "DiarrheaNotebook",
    description: "ПКМ по пользователю → «Написать в тетрадь поноса». Рука достаёт тетрадь и ручкой пишет ник. Полная страница остаётся как есть, новая открывается, только когда пишешь следующее имя (тогда можно писать и уже записанных). Записал себя — экран заливает говном, рука вытирает салфеткой, тетрадь закрывается. ПКМ по записанному → «Просмотреть тетрадь».",
    authors: [{ name: "You", id: 0n }], // подставь свой Discord ID
    settings,

    contextMenus: {
        "user-context": UserContext
    },

    async start() {
        destroyed = false;
        pending = 0;
        viewing = false;
        queue = Promise.resolve();

        const saved = await DataStore.get<NotebookState>(STORE_KEY);
        if (saved && Array.isArray(saved.entries)) state = saved;

        styleEl = document.createElement("style");
        styleEl.id = "vc-diarrhea-notebook-style";
        styleEl.textContent = CSS;
        document.head.appendChild(styleEl);
    },

    stop() {
        destroyed = true;
        viewing = false;
        clearTimeout(closeTimer);
        ui?.root.remove();
        ui = null;
        fxRoot?.remove();
        fxRoot = null;
        styleEl?.remove();
        styleEl = null;
        measureCtx = null;
        queue = Promise.resolve();
        pending = 0;
    }
});