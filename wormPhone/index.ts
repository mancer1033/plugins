import definePlugin from "@utils/types";

import { wormAudio } from "./audio";
import { closePhone, onPhoneClosed, openPhone } from "./phone";
import { settings } from "./settings";
import { CSS, wormSvg } from "./styles";

const ATTR = "data-worm-plugin";
const STYLE_ID = "worm-plugin-style";
const BUTTON_SELECTOR = 'button, [role="button"]';

const DEFAULT_LABELS = [
    "disconnect", "leave call", "hang up", "end call",
    "отключиться", "покинуть звонок", "выйти из звонка", "завершить звонок"
];

type Kind = "bar" | "panel" | "fallback";
interface Target {
    group: HTMLElement;
    kind: Kind;
    anchor: HTMLElement;
}

let observer: MutationObserver | null = null;
let pending: number | null = null;
let interval: number | null = null;

const afterClick = () => {
    // Discord перерисовывает ряд кнопок после нажатия (демонстрация, камера…) — возвращаем червячка
    for (const ms of [60, 250, 700, 1500]) setTimeout(ensureButtons, ms);
};

const isButton = (el: Element) => el.tagName === "BUTTON" || el.getAttribute("role") === "button";

// ───────────── Поиск места ─────────────

/** Якоря: красная «Отключиться» и надпись «Голосовая связь подключена». */
function findAnchors(): HTMLElement[] {
    const labels = [...DEFAULT_LABELS];
    const custom = settings.store.disconnectLabel?.trim().toLowerCase();
    if (custom) labels.push(custom);

    const out: HTMLElement[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("[aria-label]")) {
        if (el.closest(`[${ATTR}], .wp-backdrop`) || !isButton(el)) continue;
        const label = el.getAttribute("aria-label")!.trim().toLowerCase();
        if (labels.some(l => label === l || label.startsWith(l))) out.push(el);
    }
    document.querySelectorAll<HTMLElement>('[class*="rtcConnectionStatus"]').forEach(el => {
        if (!el.closest(`[${ATTR}], .wp-backdrop`)) out.push(el);
    });
    return out;
}

/** Большая панель звонка: группа кнопок слева от красной кнопки. */
function findBarGroup(disc: HTMLElement): HTMLElement | null {
    let node: HTMLElement | null = disc;
    for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
        const prev = node.previousElementSibling as HTMLElement | null;
        if (prev && prev.querySelectorAll(BUTTON_SELECTOR).length >= 2) return prev;
    }
    return null;
}

/** «Чистая» кнопка ряда: сама кнопка либо обёртка ровно с одной кнопкой и без текста. */
function isPlainButton(c: Element) {
    if (c.hasAttribute(ATTR)) return true;
    if ((c.textContent ?? "").trim()) return false;
    if (isButton(c)) return true;
    return c.querySelectorAll(BUTTON_SELECTOR).length === 1;
}

/** Голосовая панель слева внизу: ряд кнопок (камера, демонстрация, активности, саундборд) под строками статуса. */
function findPanelRow(anchor: HTMLElement): HTMLElement | null {
    let node: HTMLElement | null = anchor.parentElement;
    for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
        for (const d of node.querySelectorAll<HTMLElement>("div")) {
            if (d.contains(anchor) || d.hasAttribute(ATTR) || d.closest(".wp-backdrop")) continue;
            if (!(anchor.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
            const kids = [...d.children];
            if (kids.length < 3 || !kids.every(isPlainButton)) continue;
            // это должны быть широкие кнопки панели, а не мелкие иконки
            const real = kids.filter(c => !c.hasAttribute(ATTR));
            if (real.some(c => c.getBoundingClientRect().width < 40)) continue;
            return d;
        }
    }
    return null;
}

function resolveTarget(anchor: HTMLElement): Target | null {
    const isStatus = !anchor.hasAttribute("aria-label");
    const width = anchor.getBoundingClientRect().width;

    if (!isStatus && width > 50) {
        const g = findBarGroup(anchor);
        if (g) return { group: g, kind: "bar", anchor };
    }
    const row = findPanelRow(anchor);
    if (row) return { group: row, kind: "panel", anchor };

    if (!isStatus && anchor.parentElement) return { group: anchor.parentElement, kind: "fallback", anchor };
    return null;
}

// ───────────── Сама кнопка ─────────────

function bindClick(el: HTMLElement) {
    el.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        openPhone();
    });
}

function makeButton(group: HTMLElement, kind: Kind): HTMLElement {
    const kids = [...group.children].filter(c => !c.hasAttribute(ATTR)) as HTMLElement[];
    const template = kind === "fallback" ? undefined : (kids[kids.length - 2] ?? kids[kids.length - 1]);

    // Клонируем соседнюю кнопку, чтобы стиль 1-в-1 совпал
    if (template) {
        const el = template.cloneNode(true) as HTMLElement;
        el.setAttribute(ATTR, "1");
        el.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
        const btn = (isButton(el) ? el : el.querySelector(BUTTON_SELECTOR)) as HTMLElement | null;
        if (btn) {
            for (const a of ["aria-pressed", "aria-expanded", "aria-haspopup", "aria-controls", "disabled", "aria-disabled", "aria-checked"]) {
                btn.removeAttribute(a);
            }
            btn.setAttribute("aria-label", "Червячок");
            btn.setAttribute("title", "Червячок");
            bindClick(btn);

            const tmp = document.createElement("div");
            tmp.innerHTML = wormSvg("wp-btn-mask", 24);
            const svg = tmp.firstElementChild as SVGElement;
            const old = btn.querySelector("svg");
            if (old) {
                const cls = old.getAttribute("class");
                if (cls) svg.setAttribute("class", cls);
                for (const a of ["width", "height"]) {
                    const v = old.getAttribute(a);
                    if (v) svg.setAttribute(a, v);
                }
                old.replaceWith(svg);
            } else {
                btn.textContent = "";
                btn.appendChild(svg);
            }
            return el;
        }
    }

    const b = document.createElement("button");
    b.className = "wp-fallback-btn";
    b.setAttribute(ATTR, "1");
    b.setAttribute("aria-label", "Червячок");
    b.title = "Червячок";
    b.innerHTML = wormSvg("wp-btn-mask", 24);
    bindClick(b);
    return b;
}

function ensureButtons() {
    pending = null;

    const targets = new Map<HTMLElement, Target>();
    for (const a of findAnchors()) {
        const t = resolveTarget(a);
        if (t && !targets.has(t.group)) targets.set(t.group, t);
    }

    // убрать кнопки, которые оказались не там (или панели уже нет)
    document.querySelectorAll(`[${ATTR}]`).forEach(el => {
        const p = el.parentElement;
        if (!p || !targets.has(p)) {
            el.remove();
            if (p?.dataset.wormGrid) {
                p.style.gridTemplateColumns = "";
                delete p.dataset.wormGrid;
            }
        }
    });

    for (const t of targets.values()) {
        if (t.group.querySelector(`:scope > [${ATTR}]`)) continue;
        const el = makeButton(t.group, t.kind);
        if (t.kind === "bar") {
            const last = t.group.lastElementChild;
            if (t.group.children.length >= 3 && last) t.group.insertBefore(el, last);
            else t.group.appendChild(el);
        } else if (t.kind === "panel") {
            t.group.appendChild(el);
            // если ряд — grid с фиксированным числом колонок, добавляем колонку, чтобы кнопка не уехала на новую строку
            if (getComputedStyle(t.group).display === "grid") {
                t.group.dataset.wormGrid = "1";
                t.group.style.gridTemplateColumns = `repeat(${t.group.children.length}, 1fr)`;
            }
        } else {
            t.group.insertBefore(el, t.anchor);
        }
    }
}

function removeAll() {
    document.querySelectorAll(`[${ATTR}]`).forEach(el => {
        const p = el.parentElement;
        el.remove();
        if (p?.dataset.wormGrid) {
            p.style.gridTemplateColumns = "";
            delete p.dataset.wormGrid;
        }
    });
}

function schedule() {
    if (pending !== null) return;
    pending = window.setTimeout(ensureButtons, 150);
}

export default definePlugin({
    name: "WormPhone",
    description: "Кнопка с червячком в голосовой панели: достаёшь телефон и играешь в змейку. Рекорд, звуки и музыка настраиваются.",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);

        observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        // страховка: если Discord перерисовал панель и наблюдатель что-то пропустил
        interval = window.setInterval(ensureButtons, 1500);
        document.addEventListener("click", afterClick, true);
        // после закрытия телефона сразу проверяем, что кнопка на месте
        onPhoneClosed(() => {
            ensureButtons();
            setTimeout(ensureButtons, 300);
        });
        ensureButtons();
    },

    stop() {
        observer?.disconnect();
        observer = null;
        if (interval !== null) clearInterval(interval);
        interval = null;
        document.removeEventListener("click", afterClick, true);
        if (pending !== null) clearTimeout(pending);
        pending = null;
        onPhoneClosed(null);
        closePhone(true);
        removeAll();
        document.getElementById(STYLE_ID)?.remove();
        wormAudio.dispose();
    }
});