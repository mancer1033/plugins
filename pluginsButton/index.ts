// @ts-nocheck
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { SettingsRouter } from "@webpack/common";
import * as Common from "@webpack/common";

// В новых версиях Vencord/Equicord `Toasts` убрали из @webpack/common, а showToast теперь функция самого Discord.
const commonAny: any = Common;
let toastTypes: any;
function toastTypeOf(kind: "MESSAGE" | "SUCCESS" | "FAILURE") {
    if (toastTypes === undefined) {
        toastTypes = commonAny.Toasts?.Type ?? null; // старые версии
        if (!toastTypes) {
            try {
                const m = (globalThis as any).Vencord?.Webpack?.findByProps?.("MESSAGE", "SUCCESS", "FAILURE");
                const vals = m && [m.MESSAGE, m.SUCCESS, m.FAILURE];
                if (vals && vals.every((v: any) => typeof v === typeof vals[0]) && new Set(vals).size === 3) toastTypes = m;
            } catch { }
        }
        toastTypes ??= null;
    }
    return toastTypes?.[kind];
}
const ToastType = {
    get MESSAGE() { return toastTypeOf("MESSAGE"); },
    get SUCCESS() { return toastTypeOf("SUCCESS"); },
    get FAILURE() { return toastTypeOf("FAILURE"); },
};
const showToast = (message: string, type?: any) => {
    try {
        commonAny.showToast(message, type);
    } catch (e) {
        console.warn("[toast]", message, e);
    }
};

const BTN_ATTR = "data-pluginsbtn";
const LABEL_ATTR = "data-pluginsbtn-label";
const LIST_ITEM_ID = "private-channels___pluginsbtn";

const settings = definePluginSettings({
    label: {
        type: OptionType.STRING,
        description: "Подпись на кнопке",
        default: "Плагины",
    },
    settingsKey: {
        type: OptionType.STRING,
        description: "Раздел настроек, который пробуем открыть первым (если не сработает, плагин сам найдёт вкладку Plugins)",
        default: "EquicordPlugins",
    },
});

// Кнопка встаёт после первого найденного пункта из этого списка (Задания, Магазин и т.д.)
const ANCHORS = [
    'a[href="/quest-home"]',
    'a[href="/quests"]',
    'a[href="/shop"]',
    'a[href="/store"]',
    'a[href="/message-requests"]',
    'a[href="/channels/@me"]',
];

// Иконка «пазл» (Material Design, extension)
const PUZZLE_PATH =
    "M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z";

let timer: any = null;
let observer: MutationObserver | null = null;
let raf = 0;
let btnEl: Element | null = null;     // наша кнопка и её сосед-«якорь»: быстрая проверка без поиска по DOM
let anchorEl: Element | null = null;
let watched: Element | null = null;   // за каким контейнером следит observer
let opening = false;

// ───────── Открытие страницы плагинов ─────────

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function waitFor<T>(fn: () => T | null | undefined, timeout: number): Promise<T | null> {
    const end = Date.now() + timeout;
    do {
        const v = fn();
        if (v) return v;
        await sleep(50);
    } while (Date.now() < end);
    return null;
}

// Ищем вкладку «Plugins» в боковой панели настроек (не нашу кнопку)
function findPluginsTab(): HTMLElement | null {
    const text = (t: Element) => (t.textContent ?? "").trim();
    const notOurs = (t: Element) => !t.closest(`[${BTN_ATTR}]`);

    const tabs = Array.from(document.querySelectorAll('[role="tab"], [aria-selected]')).filter(notOurs) as HTMLElement[];
    const byTab =
        tabs.find(t => /^(equicord\s+)?(plugins|плагины)$/i.test(text(t))) ??
        tabs.find(t => /plugins|плагин/i.test(text(t)));
    if (byTab) return byTab;

    // Запасной вариант: любой элемент боковой панели с точным текстом «Plugins»
    const leaf = Array.from(document.querySelectorAll('[class*="sidebar" i] *, nav *')).find(
        el => el.children.length === 0 && /^(plugins|плагины)$/i.test(text(el)) && notOurs(el)
    );
    return leaf ? ((leaf.closest('[role="tab"]') ?? leaf) as HTMLElement) : null;
}

function clickUserSettingsCog() {
    const cog = document.querySelector(
        'button[aria-label="User Settings"], button[aria-label="Настройки пользователя"]'
    ) as HTMLElement | null;
    cog?.click();
}

async function openPlugins() {
    if (opening) return;
    opening = true;
    try {
        const attempt = async (open: () => void) => {
            try {
                open();
            } catch (e) {
                console.debug("[PluginsButton]", e);
                return false;
            }
            const tab = await waitFor(findPluginsTab, 1200);
            if (!tab) return false;
            if (tab.getAttribute("aria-selected") !== "true") tab.click();
            return true;
        };

        const keys = Array.from(new Set([settings.store.settingsKey, "EquicordPlugins", "VencordPlugins"].filter(Boolean)));
        for (const key of keys) {
            if (await attempt(() => SettingsRouter.open(key))) return;
        }
        if (await attempt(clickUserSettingsCog)) return;

        showToast("Не удалось открыть страницу плагинов", ToastType.FAILURE);
    } finally {
        opening = false;
    }
}

// ───────── Кнопка в боковой панели ─────────

function findAnchor(): HTMLElement | null {
    for (const selector of ANCHORS) {
        const link = document.querySelector(selector);
        if (link) return (link.closest("li") ?? link.parentElement) as HTMLElement;
    }
    return null;
}

// Минимальные стили — только как запасной вариант, если подпись из копии не отобразилась
function forceVisible(el: HTMLElement) {
    Object.assign(el.style, {
        display: "block",
        visibility: "visible",
        opacity: "1",
        color: "var(--interactive-normal, #b5bac1)",
        fontSize: "16px",
        fontWeight: "500",
        lineHeight: "20px",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        minWidth: "0",
    });
}

function addOwnLabel(btn: HTMLElement, svgParent: HTMLElement | null, label: string) {
    const container = (svgParent?.parentElement ?? btn) as HTMLElement;
    container.style.display = "flex";
    container.style.alignItems = "center";
    const span = document.createElement("div");
    span.textContent = label;
    span.style.marginLeft = "12px";
    forceVisible(span);
    span.setAttribute(LABEL_ATTR, "1");
    container.appendChild(span);
}

/**
 * Кнопка — копия соседнего пункта меню со ВСЕМИ его классами Discord,
 * поэтому hover, фокус, размеры, шрифт и цвета приходят от самого Discord (без своих inline-стилей).
 * Убираем только «выбранное» состояние и всё, что превращает пункт в ссылку.
 */
function buildButton(source: HTMLElement): HTMLElement {
    const label = settings.store.label || "Плагины";
    const btn = source.cloneNode(true) as HTMLElement;
    btn.setAttribute(BTN_ATTR, "1");

    // Убираем бейджи («Новое» и т.п.)
    btn.querySelectorAll('[class*="badge" i]').forEach(el => el.remove());

    for (const el of [btn, ...Array.from(btn.querySelectorAll("*"))] as HTMLElement[]) {
        // Копия не должна выглядеть «выбранной», но hover/focus-классы остаются
        for (const cls of Array.from(el.classList)) {
            if (/selected/i.test(cls)) el.classList.remove(cls);
        }
        el.removeAttribute("aria-current");
        el.removeAttribute("aria-label");
        el.removeAttribute("id");
        el.removeAttribute("href"); // без этого клик перезагрузил бы страницу
        // Свой уникальный id в списке, чтобы навигация стрелками не путала нас с оригиналом
        if (el.hasAttribute("data-list-item-id")) el.setAttribute("data-list-item-id", LIST_ITEM_ID);
    }

    // Иконка
    const oldSvg = btn.querySelector("svg");
    let svgParent: HTMLElement | null = null;
    if (oldSvg) {
        svgParent = oldSvg.parentElement;
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        for (const attr of ["class", "width", "height"]) {
            const v = oldSvg.getAttribute(attr);
            if (v) svg.setAttribute(attr, v);
        }
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("fill", "currentColor");
        path.setAttribute("d", PUZZLE_PATH);
        svg.appendChild(path);
        oldSvg.replaceWith(svg);
    }

    // Подпись: первый листовой элемент с текстом получает наш текст, остальной текст копии убираем
    const leafWithText = Array.from(btn.querySelectorAll("*")).find(
        el => el.children.length === 0 && (el.textContent ?? "").trim()
    ) as HTMLElement | undefined;

    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement !== leafWithText && n.nodeValue?.trim()) n.nodeValue = "";
    }

    if (leafWithText) {
        leafWithText.textContent = label; // стили подписи остаются дискордовскими
        leafWithText.setAttribute(LABEL_ATTR, "1");
    } else {
        addOwnLabel(btn, svgParent, label);
    }

    // Интерактивный элемент внутри пункта (у Discord это обычно <a>): делаем его настоящей кнопкой
    const inner = (btn.querySelector('a, [role="link"], [role="button"], [tabindex]') ?? btn) as HTMLElement;
    inner.setAttribute("role", "button");
    if (!inner.hasAttribute("tabindex")) inner.setAttribute("tabindex", "-1"); // как у остальных пунктов (roving tabindex)
    inner.style.cursor = "pointer";

    const activate = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        openPlugins();
    };
    btn.addEventListener("click", activate, true);
    btn.addEventListener(
        "keydown",
        e => {
            if (e.key === "Enter" || e.key === " ") activate(e);
        },
        true
    );

    return btn;
}

// Discord перерисовывает боковую панель, поэтому следим за DOM и проверяем, что кнопка на месте
function watch(parent: Element | null) {
    if (parent === watched) return;
    observer?.disconnect();
    watched = parent;
    // следим только за тем рядом, где стоит кнопка (а не за всем Discord) — и только за добавлением/удалением соседей
    if (parent) observer?.observe(parent, { childList: true });
}

function sync() {
    if (document.hidden) return;

    // быстрый путь: кнопка на месте — больше ничего не делаем (никаких querySelector)
    if (btnEl?.isConnected && anchorEl?.isConnected && anchorEl.nextElementSibling === btnEl) return;

    const existing = document.querySelector(`[${BTN_ATTR}]`);
    const anchor = findAnchor();

    if (!anchor) {
        existing?.remove();
        btnEl = anchorEl = null;
        watch(null);
        return;
    }
    if (existing && anchor.nextElementSibling === existing) {
        btnEl = existing;
        anchorEl = anchor;
        watch(anchor.parentElement);
        return;
    }

    existing?.remove();
    const btn = buildButton(anchor);
    anchor.after(btn);
    btnEl = btn;
    anchorEl = anchor;
    watch(anchor.parentElement);

    // Если подпись не видна — подставляем свою
    requestAnimationFrame(() => {
        const labelEl = btn.querySelector(`[${LABEL_ATTR}]`) as HTMLElement | null;
        const visible = labelEl && labelEl.getBoundingClientRect().width > 8;
        if (visible || !btn.isConnected) return;
        labelEl?.remove();
        const svg = btn.querySelector("svg");
        addOwnLabel(btn, (svg?.parentElement ?? null) as HTMLElement | null, settings.store.label || "Плагины");
    });
}

function scheduleSync() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
        raf = 0;
        sync();
    });
}

export default definePlugin({
    name: "PluginsButton",
    description: "Кнопка «Плагины» рядом с Друзья / Задания в боковой панели: открывает страницу плагинов в настройках",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        // Раньше тут был observer на весь document.body: он срабатывал на КАЖДОЕ изменение в Discord
        // (чат, набор текста, индикаторы голоса). Теперь он следит только за рядом с кнопкой,
        // а когда кнопки нет (другая страница), хватает редкой проверки по таймеру.
        observer = new MutationObserver(scheduleSync);
        timer = setInterval(sync, 1500);
        sync();
    },

    stop() {
        observer?.disconnect();
        observer = null;
        watched = btnEl = anchorEl = null;
        cancelAnimationFrame(raf);
        raf = 0;
        clearInterval(timer);
        document.querySelectorAll(`[${BTN_ATTR}]`).forEach(el => el.remove());
    },
});