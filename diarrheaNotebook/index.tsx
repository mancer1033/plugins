/*
 * Equicord plugin: Тетрадь поноса
 * ПКМ по пользователю -> "Написать в тетрадь поноса" / "Просмотреть тетрадь"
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
const TIP_X = 19; // кончик ручки в SVG
const TIP_Y = 202;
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

.vc-dn-hand{position:absolute;left:0;top:0;width:240px;height:240px;pointer-events:none;will-change:transform;z-index:5}
.vc-dn-wob{width:240px;height:240px;transform-origin:${TIP_X}px ${TIP_Y}px;transition:transform .09s linear}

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
.vc-dn-fx-cell{position:absolute;will-change:transform,opacity}
.vc-dn-fx-hand{position:absolute;left:0;top:0;width:300px;height:200px;transform-origin:75px 110px;will-change:transform}
`;

/* ───────────────────────── рука с ручкой и рука с бумагой ───────────────────────── */

const SKIN = `fill="#f2c9a5" stroke="#b98a63" stroke-width="2" stroke-linejoin="round"`;

const HAND_SVG = `
<svg viewBox="0 0 240 240" width="240" height="240" style="overflow:visible">
  <line x1="30" y1="190" x2="172" y2="43" stroke="#1d3f94" stroke-width="10" stroke-linecap="round"/>
  <line x1="33" y1="186" x2="168" y2="46" stroke="#5f8cf0" stroke-width="2.5" stroke-linecap="round"/>
  <polygon points="33.2,193.1 26.8,186.9 19,201.5" fill="#e9d6b4" stroke="#8b7650" stroke-width="1"/>
  <polygon points="22,198 19,201.5 23,199.8" fill="#111"/>
  <ellipse cx="140" cy="146" rx="17" ry="12" transform="rotate(-30 140 146)" ${SKIN}/>
  <ellipse cx="158" cy="156" rx="17" ry="12" transform="rotate(-30 158 156)" ${SKIN}/>
  <ellipse cx="177" cy="161" rx="15" ry="11" transform="rotate(-30 177 161)" ${SKIN}/>
  <polygon points="172,100 225,48 405,-124 352,-172" ${SKIN}/>
  <polygon points="215,59 268,7 405,-124 352,-172" fill="#23232b" stroke="#111" stroke-width="2" stroke-linejoin="round"/>
  <ellipse cx="160" cy="97" rx="48" ry="37" transform="rotate(-45 160 97)" ${SKIN}/>
  <ellipse cx="97" cy="113" rx="40" ry="10" transform="rotate(-33 97 113)" ${SKIN}/>
  <ellipse cx="106" cy="136" rx="36" ry="10" transform="rotate(-25 106 136)" ${SKIN}/>
  <path d="M60 156 q6 -6 12 -2" stroke="#b98a63" stroke-width="2" fill="none" stroke-linecap="round"/>
</svg>`;

// рука с комком туалетной бумаги (центр комка ≈ 75,110)
const TP_SVG = `
<svg viewBox="0 0 300 200" width="300" height="200" style="overflow:visible">
  <polygon points="170,70 330,40 330,160 170,150" ${SKIN}/>
  <polygon points="250,52 520,6 520,194 250,158" fill="#23232b" stroke="#111" stroke-width="2" stroke-linejoin="round"/>
  <ellipse cx="150" cy="112" rx="62" ry="46" ${SKIN}/>
  <g fill="#fff" stroke="#cfcfcf" stroke-width="2">
    <circle cx="62" cy="112" r="46"/><circle cx="40" cy="90" r="30"/><circle cx="42" cy="138" r="32"/>
    <circle cx="90" cy="76" r="28"/><circle cx="94" cy="146" r="30"/><circle cx="102" cy="110" r="30"/>
  </g>
  <g fill="#6b4423" opacity=".55">
    <ellipse cx="52" cy="106" rx="16" ry="11"/><ellipse cx="78" cy="132" rx="12" ry="8"/><ellipse cx="34" cy="132" rx="9" ry="7"/>
  </g>
  <g stroke="#dcdcdc" stroke-width="1.5" fill="none">
    <path d="M30 100 q14 -10 30 0"/><path d="M60 140 q16 8 34 -2"/><path d="M80 90 q14 -8 22 4"/>
  </g>
  <ellipse cx="124" cy="80" rx="26" ry="11" transform="rotate(-20 124 80)" ${SKIN}/>
  <ellipse cx="130" cy="114" rx="26" ry="11" ${SKIN}/>
  <ellipse cx="124" cy="146" rx="26" ry="11" transform="rotate(20 124 146)" ${SKIN}/>
</svg>`;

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
        <div class="vc-dn-hand"><div class="vc-dn-wob">${HAND_SVG}</div></div>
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
    for (let i = 0; i < 26; i++) {
        const size = rnd(h * 0.12, h * 0.3);
        ctx.save();
        ctx.translate(rnd(0, w), rnd(0, h));
        ctx.rotate(rnd(-0.8, 0.8));
        ctx.font = `${Math.round(size)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText("💩", 0, 0);
        ctx.restore();
    }
}

async function poopEffect() {
    const W = window.innerWidth, H = window.innerHeight;
    const rows = 4, cols = 6;

    const root = el("div", "vc-dn-fx");
    document.body.appendChild(root);
    fxRoot = root;

    const scale = Math.min(0.5, 1280 / W);
    const mw = Math.ceil(W * scale), mh = Math.ceil(H * scale);
    const master = document.createElement("canvas");
    master.width = mw;
    master.height = mh;
    drawPoop(master.getContext("2d")!, mw, mh);

    const cw = mw / cols, ch = mh / rows;
    const cells: HTMLCanvasElement[][] = [];
    for (let r = 0; r < rows; r++) {
        cells.push([]);
        for (let c = 0; c < cols; c++) {
            const cv = document.createElement("canvas");
            cv.width = Math.ceil(cw) + 1;
            cv.height = Math.ceil(ch) + 1;
            cv.getContext("2d")!.drawImage(master, c * cw, r * ch, cw + 1, ch + 1, 0, 0, cv.width, cv.height);
            cv.className = "vc-dn-fx-cell";
            cv.style.left = `${(c * 100) / cols}%`;
            cv.style.top = `${(r * 100) / rows}%`;
            cv.style.width = `calc(${100 / cols}% + 1px)`;
            cv.style.height = `calc(${100 / rows}% + 1px)`;
            root.appendChild(cv);
            cells[r].push(cv);
        }
    }
    master.width = 0; // освобождаем память

    // всё летит сверху и шлёпается
    for (const row of cells) for (const cv of row) {
        cv.animate(
            [{ transform: "translateY(-115vh)" }, { transform: "translateY(0)" }],
            { duration: 380, delay: Math.random() * 450, easing: "cubic-bezier(.3,1.25,.6,1)", fill: "both" }
        );
    }
    await wait(450 + 380 + 1000);

    // рука с туалетной бумагой вытирает змейкой, плитки исчезают по мере прохода
    const hand = el("div", "vc-dn-fx-hand");
    hand.innerHTML = TP_SVG;
    root.appendChild(hand);

    const s = Math.max(0.5, H / rows / 128);
    const D = 5000, tEntry = 400, tRow = 1050, tWipe = 930, step = tWipe / cols;
    const rowY = (r: number) => ((r + 0.5) * H) / rows;
    const frames: { t: number; x: number; y: number; }[] = [{ t: 0, x: -220, y: rowY(0) }];

    for (let r = 0; r < rows; r++) {
        const dir = r % 2 === 0 ? 1 : -1;
        const x0 = dir > 0 ? -40 : W + 40;
        const t0 = tEntry + r * tRow;
        for (let j = 0; j <= cols; j++) {
            frames.push({
                t: t0 + j * step,
                x: x0 + dir * (j / cols) * (W + 80),
                y: rowY(r) + (j % 2 ? -1 : 1) * H * 0.015
            });
        }
    }
    frames.push({ t: D, x: -260, y: rowY(rows - 1) });

    hand.animate(
        frames.map(f => ({
            offset: f.t / D,
            transform: `translate(${f.x - 75}px, ${f.y - 110}px) scale(${s})`
        })),
        { duration: D, easing: "linear", fill: "forwards" }
    );

    for (let r = 0; r < rows; r++) {
        const dir = r % 2 === 0 ? 1 : -1;
        for (let c = 0; c < cols; c++) {
            const idx = dir > 0 ? c : cols - 1 - c;
            const hit = tEntry + r * tRow + idx * step - 60;
            cells[r][c].animate([{ opacity: 1 }, { opacity: 0 }], { delay: Math.max(0, hit), duration: 260, fill: "forwards" });
        }
    }

    await wait(D + 300);

    for (const row of cells) for (const cv of row) cv.width = 0;
    root.remove();
    if (fxRoot === root) fxRoot = null;
}

/* ───────────────────────── задачи ───────────────────────── */

async function writeJob(user: User) {
    const name = displayName(user);

    if (state.entries.some(e => e.id === user.id)) {
        showToast(`${name} уже записан на этой странице`);
        return;
    }

    clearTimeout(closeTimer);
    let u: Ui | undefined;
    try {
        u = await openNotebook(true); // пока пишем, фон нельзя нажимать

        const max = maxLines();
        if (state.entries.length >= max) await flipPage(u); // на случай, если лимит уменьшили в настройках

        await writeName(u, name);
        state.entries.push({ id: user.id, name });
        void saveState();

        // записал самого себя
        if (settings.store.selfPoopEffect && UserStore.getCurrentUser()?.id === user.id) {
            await poopEffect();
        }

        if (state.entries.length >= max) {
            await wait(600);
            await flipPage(u);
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
    closeTimer = window.setTimeout(() => {
        queue = queue.then(closeNotebook).catch(() => { });
    }, 1800);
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

    const written = state.entries.some(e => e.id === user.id);

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="vc-diarrhea-notebook"
                label={brownLabel(written ? "Просмотреть тетрадь" : "Написать в тетрадь поноса") as any}
                action={() => enqueueTask(written ? viewJob : () => writeJob(user))}
            />
        </Menu.MenuGroup>
    );
};

/* ───────────────────────── плагин ───────────────────────── */

export default definePlugin({
    name: "DiarrheaNotebook",
    description: "ПКМ по пользователю → «Написать в тетрадь поноса». Рука достаёт тетрадь и ручкой пишет ник. Страница заполнилась — листается и ложится слева, старые записи удаляются. ПКМ по записанному → «Просмотреть тетрадь».",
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