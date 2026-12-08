import definePlugin from "@utils/types";

import { wormAudio } from "./audio";
import { closePhone, openPhone } from "./phone";
import { settings } from "./settings";
import { CSS, wormSvg } from "./styles";

const ATTR = "data-worm-plugin";
const STYLE_ID = "worm-plugin-style";
const BUTTON_SELECTOR = 'button, [role="button"]';

const DEFAULT_LABELS = [
    "disconnect", "leave call", "hang up", "end call",
    "отключиться", "покинуть звонок", "выйти из звонка", "завершить звонок"
];

let observer: MutationObserver | null = null;
let pending: number | null = null;

function isButton(el: Element) {
    return el.tagName === "BUTTON" || el.getAttribute("role") === "button";
}

/** Красная кнопка «Отключиться». Если их две (мини‑панель и большая панель звонка) — берём самую широкую. */
function findDisconnect(): HTMLElement | null {
    const labels = [...DEFAULT_LABELS];
    const custom = settings.store.disconnectLabel?.trim().toLowerCase();
    if (custom) labels.push(custom);

    let best: HTMLElement | null = null;
    let bestWidth = -1;
    for (const el of document.querySelectorAll<HTMLElement>("[aria-label]")) {
        if (el.closest(`[${ATTR}]`) || !isButton(el)) continue;
        const label = el.getAttribute("aria-label")!.trim().toLowerCase();
        if (!labels.some(l => label === l || label.startsWith(l))) continue;
        const w = el.getBoundingClientRect().width;
        if (w > bestWidth) {
            best = el;
            bestWidth = w;
        }
    }
    return best;
}

/** Группа кнопок (демонстрация, активности, саундборд…) слева от красной кнопки. */
function findGroup(disc: HTMLElement): HTMLElement | null {
    let node: HTMLElement | null = disc;
    for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
        const prev = node.previousElementSibling as HTMLElement | null;
        if (prev && prev.querySelectorAll(BUTTON_SELECTOR).length >= 2) return prev;
    }
    return null;
}

function makeButton(group: HTMLElement | null): HTMLElement {
    const kids = group ? [...group.children].filter(c => !c.hasAttribute(ATTR)) : [];
    const template = (kids[kids.length - 2] ?? kids[kids.length - 1]) as HTMLElement | undefined;

    // Клонируем соседнюю кнопку, чтобы стиль 1-в-1 совпал с остальными
    if (template) {
        const el = template.cloneNode(true) as HTMLElement;
        el.setAttribute(ATTR, "1");
        el.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
        const btn = (isButton(el) ? el : el.querySelector(BUTTON_SELECTOR)) as HTMLElement | null;
        if (btn) {
            for (const a of ["aria-pressed", "aria-expanded", "aria-haspopup", "aria-controls", "disabled", "aria-disabled"]) btn.removeAttribute(a);
            btn.setAttribute("aria-label", "Червячок");
            btn.setAttribute("title", "Червячок");
            btn.addEventListener("click", e => {
                e.preventDefault();
                e.stopPropagation();
                openPhone();
            });
            const old = btn.querySelector("svg");
            const tmp = document.createElement("div");
            tmp.innerHTML = wormSvg("wp-btn-mask", 24);
            const svg = tmp.firstElementChild as SVGElement;
            if (old) {
                const cls = old.getAttribute("class");
                if (cls) svg.setAttribute("class", cls);
                const w = old.getAttribute("width");
                const h = old.getAttribute("height");
                if (w) svg.setAttribute("width", w);
                if (h) svg.setAttribute("height", h);
                old.replaceWith(svg);
            } else {
                btn.textContent = "";
                btn.appendChild(svg);
            }
            return el;
        }
    }

    // Запасной вариант, если не удалось найти соседа для клонирования
    const b = document.createElement("button");
    b.className = "wp-fallback-btn";
    b.setAttribute(ATTR, "1");
    b.setAttribute("aria-label", "Червячок");
    b.title = "Червячок";
    b.innerHTML = wormSvg("wp-btn-mask", 24);
    b.addEventListener("click", e => {
        e.preventDefault();
        e.stopPropagation();
        openPhone();
    });
    return b;
}

function removeButtons() {
    document.querySelectorAll(`[${ATTR}]`).forEach(el => el.remove());
}

function ensureButton() {
    pending = null;
    const disc = findDisconnect();
    if (!disc) {
        removeButtons();
        return;
    }

    const group = findGroup(disc);
    const existing = document.querySelector(`[${ATTR}]`);
    const parent = group ?? disc.parentElement;
    if (existing && existing.parentElement === parent) return;

    removeButtons();
    const el = makeButton(group);
    if (group) {
        // перед последней кнопкой («Ещё» / «…»), если она там есть
        const last = group.lastElementChild;
        if (group.children.length >= 3 && last) group.insertBefore(el, last);
        else group.appendChild(el);
    } else {
        disc.parentElement?.insertBefore(el, disc);
    }
}

function schedule() {
    if (pending !== null) return;
    pending = window.setTimeout(ensureButton, 200);
}

export default definePlugin({
    name: "WormPhone",
    description: "Кнопка с червячком в панели звонка: достаёшь телефон и играешь в змейку. Рекорд, звуки и музыка настраиваются.",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);

        observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        ensureButton();
    },

    stop() {
        observer?.disconnect();
        observer = null;
        if (pending !== null) clearTimeout(pending);
        pending = null;
        closePhone(true);
        removeButtons();
        document.getElementById(STYLE_ID)?.remove();
        wormAudio.dispose();
    }
});
