/*
 * ServerDock v9 — плагин для Equicord
 *
 * - Список серверов слева / справа / снизу
 * - Цвет панели подстраивается под интерфейс (определяется по реальному цвету страницы Discord),
 *   можно выбрать источник цвета или задать свой
 * - Полоска-индикатор у иконки сервера подстраивается под сторону дока: слева — слева,
 *   справа — справа, снизу — горизонтальная под иконкой. Полоска находится по структуре DOM,
 *   а не по названию класса, поэтому не ломается при обновлениях Discord
 * - Автоскрытие как панель задач Windows + «сдвиг интерфейса»
 * - Снизу — компактный док по центру; колесо мыши листает его плавно
 * - Дружит с HoverAnimations (список находится по data-list-id)
 * - Лёгкий: никаких замеров вёрстки при движении мыши
 *
 * Установка: src/userplugins/serverDock/ -> pnpm build -> перезапуск Discord.
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher } from "@webpack/common";

type Position = "left" | "right" | "bottom";
type AnimStyle = "slide" | "fade" | "zoom" | "spring";

const NAV = "[data-sd-nav]";
const LIST = '[data-list-id="guildsnav"]';
const GUILD_ITEM = '[data-list-item-id^="guildsnav___"]';
const CELL_STOP = `${LIST}, nav, [class*="scroller"]`;

const SIZE = 72;      // ширина вертикального списка
const DOCK = 68;      // толщина горизонтального дока
const HEADROOM = 56;  // запас над доком для увеличенных иконок (Dock-эффект HoverAnimations)
const STYLE_ID = "eq-server-dock-style";

const settings = definePluginSettings({
    position: {
        type: OptionType.SELECT,
        description: "Где находится список серверов",
        options: [
            { label: "Слева (по умолчанию)", value: "left", default: true },
            { label: "Справа", value: "right" },
            { label: "Снизу (компактный док)", value: "bottom" }
        ],
        onChange: refresh
    },
    bgSource: {
        type: OptionType.SELECT,
        description: "Цвет фона панели серверов (когда стеклянный режим выключен)",
        options: [
            { label: "Как у интерфейса (определяется автоматически)", value: "auto", default: true },
            { label: "Как у страницы / чата (переменная темы)", value: "page" },
            { label: "Как у сайдбара (список каналов)", value: "sidebar" },
            { label: "Родной цвет Discord (тёмная рамка)", value: "native" }
        ],
        onChange: refresh
    },
    customBg: {
        type: OptionType.STRING,
        description: "Свой цвет фона панели, например #0b0b0c или rgb(10,10,12). Если заполнено — перекрывает пункт выше",
        default: "",
        onChange: refresh
    },
    autoHide: {
        type: OptionType.BOOLEAN,
        description: "Автоскрытие: панель появляется, когда курсор у края экрана",
        default: true,
        onChange: refresh
    },
    pushMode: {
        type: OptionType.SELECT,
        description: "Сдвиг интерфейса при появлении панели (чтобы она ничего не закрывала)",
        options: [
            { label: "Плавно (чуть тяжелее для ПК)", value: "smooth", default: true },
            { label: "Мгновенно (самый лёгкий вариант)", value: "instant" },
            { label: "Не сдвигать (панель перекрывает интерфейс)", value: "off" }
        ],
        onChange: refresh
    },
    pushLevel: {
        type: OptionType.SLIDER,
        description: "Какой контейнер Discord двигать при сдвиге интерфейса: 0 = найти автоматически. Если интерфейс не сдвигается или сдвигается криво — попробуй 1, 2, 3… (выше по иерархии)",
        markers: [0, 1, 2, 3, 4, 5, 6],
        default: 0,
        stickToMarkers: true,
        onChange: refresh
    },
    dockCentered: {
        type: OptionType.BOOLEAN,
        description: "Снизу: компактный док по центру (выключено — на всю ширину окна)",
        default: true,
        onChange: refresh
    },
    edgeGap: {
        type: OptionType.SLIDER,
        description: "Снизу: отступ дока от края экрана (px)",
        markers: [0, 4, 8, 12, 16, 24],
        default: 8,
        stickToMarkers: false,
        onChange: refresh
    },
    iconTightness: {
        type: OptionType.SLIDER,
        description: "Снизу: насколько сблизить иконки (px с каждой стороны, 0 = как в списке слева)",
        markers: [0, 2, 4, 6, 8, 10, 12],
        default: 6,
        stickToMarkers: false,
        onChange: refresh
    },
    pillColor: {
        type: OptionType.SELECT,
        description: "Цвет полоски у иконки сервера",
        options: [
            { label: "Цвет текста темы (белая в тёмной, тёмная в светлой)", value: "theme", default: true },
            { label: "Акцентный цвет темы", value: "accent" }
        ],
        onChange: refresh
    },
    smoothWheel: {
        type: OptionType.BOOLEAN,
        description: "Снизу: плавная прокрутка дока колесом мыши (как в оригинальном Discord)",
        default: true
    },
    animation: {
        type: OptionType.BOOLEAN,
        description: "Анимация появления/скрытия",
        default: true,
        onChange: refresh
    },
    animationStyle: {
        type: OptionType.SELECT,
        description: "Стиль анимации",
        options: [
            { label: "Выезд (slide)", value: "slide", default: true },
            { label: "Плавное появление (fade)", value: "fade" },
            { label: "Масштаб (zoom)", value: "zoom" },
            { label: "Пружинка (spring)", value: "spring" }
        ],
        onChange: refresh
    },
    animationSpeed: {
        type: OptionType.SLIDER,
        description: "Длительность анимации (мс)",
        markers: [100, 150, 200, 250, 300, 400, 500, 600],
        default: 250,
        stickToMarkers: false,
        onChange: refresh
    },
    triggerSize: {
        type: OptionType.SLIDER,
        description: "Ширина зоны у края экрана, в которой панель появляется (px)",
        markers: [2, 4, 6, 8, 10, 12, 16, 24, 32],
        default: 10,
        stickToMarkers: false
    },
    triggerArea: {
        type: OptionType.SELECT,
        description: "Снизу: где у края реагировать на курсор",
        options: [
            { label: "Только напротив дока (с запасом) — меньше случайных срабатываний", value: "dock", default: true },
            { label: "По всей длине края (как панель задач Windows)", value: "edge" }
        ]
    },
    triggerSpread: {
        type: OptionType.SLIDER,
        description: "Запас по бокам от дока для зоны срабатывания (px)",
        markers: [0, 60, 120, 160, 240, 360],
        default: 160,
        stickToMarkers: false
    },
    showDelay: {
        type: OptionType.SLIDER,
        description: "Задержка перед появлением (мс)",
        markers: [0, 30, 60, 100, 150, 250, 400],
        default: 60,
        stickToMarkers: false
    },
    hideDelay: {
        type: OptionType.SLIDER,
        description: "Задержка перед скрытием (мс)",
        markers: [0, 100, 250, 350, 500, 800, 1200],
        default: 350,
        stickToMarkers: false
    },
    peekSize: {
        type: OptionType.SLIDER,
        description: "Тонкая полоска панели у края в скрытом состоянии (px, 0 = нет). Только slide/spring",
        markers: [0, 2, 3, 4, 6, 8, 12],
        default: 0,
        stickToMarkers: false,
        onChange: refresh
    },
    glass: {
        type: OptionType.BOOLEAN,
        description: "Стеклянный фон (размытие). Красиво, но заметно нагружает видеокарту — по умолчанию выключено",
        default: false,
        onChange: refresh
    },
    keepOnMenu: {
        type: OptionType.BOOLEAN,
        description: "Не скрывать панель, пока открыто контекстное меню (ПКМ по серверу)",
        default: true
    },
    hotkey: {
        type: OptionType.BOOLEAN,
        description: "Горячая клавиша Ctrl+Alt+G — закрепить/открепить панель в открытом состоянии",
        default: true
    }
});

// ───────────────────────── состояние ─────────────────────────

let visible = false;
let pinned = false;
let menuOpen = false;
let pointerInside = false;
let navW = 0;              // кэш размера панели (без transform), чтобы не мерить вёрстку при движении мыши

let showTimer: ReturnType<typeof setTimeout> | undefined;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let slowTimer: ReturnType<typeof setInterval> | undefined;
let retagTimer: ReturnType<typeof setTimeout> | undefined;
let bgTimer: ReturnType<typeof setTimeout> | undefined;
let styleEl: HTMLStyleElement | null = null;

let navEl: HTMLElement | null = null;
let rootEl: HTMLElement | null = null;       // контейнер, который двигается (сайдбар + страница + профиль)
let rootObserver: ResizeObserver | null = null;
let observedList: Element | null = null;
let listObserver: MutationObserver | null = null;

function clearTimers() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    showTimer = hideTimer = undefined;
}

// Состояние хранится в атрибутах <html>, а не в классах: Discord при смене фокуса/темы может перезаписать
// class у <html> целиком — тогда панель «залипала» открытой, а интерфейс возвращался на место.
function syncState() {
    const el = document.documentElement;
    el.toggleAttribute("data-sd-hide", settings.store.autoHide);
    el.toggleAttribute("data-sd-open", visible);
}

function setOpen(open: boolean) {
    visible = open;
    syncState();
}

// ───────────────────────── цвет интерфейса ─────────────────────────

function alphaOf(c: string): number {
    if (!c || c === "transparent") return 0;
    const slash = c.match(/\/\s*([\d.]+%?)/);
    if (slash) {
        const v = parseFloat(slash[1]);
        return slash[1].endsWith("%") ? v / 100 : v;
    }
    const rgba = c.match(/^rgba\(([^)]+)\)$/);
    if (rgba) {
        const p = rgba[1].split(",");
        return p.length >= 4 ? parseFloat(p[3]) : 1;
    }
    return 1;
}

// Берём реальный цвет, которым нарисована страница: смотрим, что лежит под несколькими точками в
// центральной части окна, и берём самый частый сплошной цвет фона. Так цвет всегда совпадает с темой,
// какие бы переменные она ни переопределяла.
function sampleAppBg(): string | null {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const points: [number, number][] = [[0.55, 0.45], [0.7, 0.35], [0.6, 0.65], [0.8, 0.5], [0.5, 0.25]];
    const votes = new Map<string, number>();

    for (const [fx, fy] of points) {
        for (const el of document.elementsFromPoint(w * fx, h * fy)) {
            if (el.closest(NAV)) continue;
            const cs = getComputedStyle(el);
            if (cs.backgroundImage !== "none") break; // фон-картинка (обои) — цвет по ней определить нельзя
            if (alphaOf(cs.backgroundColor) >= 0.95) {
                votes.set(cs.backgroundColor, (votes.get(cs.backgroundColor) ?? 0) + 1);
                break;
            }
        }
    }

    let best: string | null = null;
    let top = 0;
    for (const [color, count] of votes) {
        if (count > top) {
            top = count;
            best = color;
        }
    }
    return best;
}

function updateAppBg(): void {
    const st = document.documentElement.style;
    if (settings.store.bgSource !== "auto" || settings.store.customBg.trim()) {
        st.removeProperty("--sd-app-bg");
        return;
    }
    const c = sampleAppBg();
    if (!c) {
        st.removeProperty("--sd-app-bg");
    } else if (st.getPropertyValue("--sd-app-bg") !== c) {
        st.setProperty("--sd-app-bg", c);
    }
}

function bgValue(): string {
    const s = settings.store;
    const custom = s.customBg.replace(/[;{}]/g, "").trim();
    if (custom) return custom;

    const page = "var(--chat-background-default,var(--background-primary,#313338))";
    const side = "var(--background-base-low,var(--background-secondary,#2b2d31))";
    const frame = "var(--bg-overlay-app-frame,var(--background-tertiary,#1e1f22))";

    switch (s.bgSource) {
        case "native": return frame;
        case "sidebar": return side;
        case "page": return page;
        default: return `var(--sd-app-bg,${page})`;
    }
}

// ───────────────────────── разметка DOM ─────────────────────────

function syncAttr(attr: string, wanted: Set<HTMLElement>): void {
    document.querySelectorAll<HTMLElement>(`[${attr}]`).forEach(el => {
        if (!wanted.has(el)) el.removeAttribute(attr);
    });
    wanted.forEach(el => {
        if (!el.hasAttribute(attr)) el.setAttribute(attr, "");
    });
}

function findNav(): HTMLElement | null {
    const list = document.querySelector<HTMLElement>(LIST);
    return (list?.closest("nav") ?? list?.closest('[class*="guilds_"]') ?? null) as HTMLElement | null;
}

// «Ячейка» сервера — ближайший предок иконки, внутри которого лежит только этот сервер
// (так же определяет её HoverAnimations).
function findCell(item: HTMLElement, nav: HTMLElement): HTMLElement {
    let cell = item;
    for (let i = 0; i < 14; i++) {
        const p = cell.parentElement;
        if (!p || p === nav || p.matches(CELL_STOP) || p.querySelectorAll(GUILD_ITEM).length > 1) break;
        cell = p;
    }
    return cell;
}

// Есть ли у элемента видимый цвет фона (полоска — это просто цветной блок).
function hasBg(el: Element): boolean {
    return alphaOf(getComputedStyle(el).backgroundColor) > 0.3;
}

// «Слепой» поиск: в новых версиях Discord в названии класса полоски может не быть слова "pill",
// поэтому ищем её по виду — пустой цветной блок (или блок с одним пустым цветным потомком),
// без текста, картинок и иконок, лежащий рядом с иконкой сервера.
function blindPill(cell: HTMLElement, item: HTMLElement): HTMLElement | null {
    const media = /^(img|svg|canvas|video)$/i;

    const pass = (insideItem: boolean): HTMLElement | null => {
        for (const el of Array.from(cell.querySelectorAll<HTMLElement>("*"))) {
            if (el === item || el.contains(item) || item.contains(el) !== insideItem) continue;
            if (media.test(el.tagName) || el.closest("svg")) continue;
            if (el.childElementCount > 1 || el.textContent?.trim()) continue;

            const kid = el.firstElementChild as HTMLElement | null;
            if (kid && (kid.childElementCount > 0 || media.test(kid.tagName))) continue;
            if (!hasBg(el) && !(kid && hasBg(kid))) continue;
            // внутри иконки берём только узкие блоки (сама полоска шириной 4–8 px)
            if (insideItem && !(parseFloat(getComputedStyle(el).width) <= 12)) continue;
            return el;
        }
        return null;
    };

    return pass(false) ?? pass(true);
}

const pillCache = new WeakMap<HTMLElement, HTMLElement | null>();

// Полоска-индикатор (маленькая белая «палочка» у иконки). Ищем внутри ячейки:
// 1) элемент с "pill" в названии класса; 2) «слепой» поиск по виду (см. blindPill).
function findPill(item: HTMLElement, nav: HTMLElement): HTMLElement | null {
    const cell = findCell(item, nav);

    const hit = pillCache.get(cell);
    if (hit !== undefined && (hit === null || (hit.isConnected && cell.contains(hit)))) return hit;

    const byClass = Array.from(cell.querySelectorAll<HTMLElement>('[class*="pill"]'))
        .find(el => !el.contains(item) && !item.contains(el));
    const found = byClass ?? blindPill(cell, item);

    pillCache.set(cell, found);
    return found;
}

// Положение полоски задаём прямо в style элемента с !important: так его не может перебить ни одна
// таблица стилей (ни Discord, ни другие плагины вроде HoverAnimations).
const PILL_PROPS = [
    "position", "left", "right", "top", "bottom", "width", "height", "margin",
    "display", "align-items", "justify-content", "transform", "pointer-events"
];
const PILL_KID_PROPS = ["margin", "width", "border-radius"];

function clearPill(pill: HTMLElement): void {
    PILL_PROPS.forEach(p => pill.style.removeProperty(p));
    Array.from(pill.children).forEach(k => PILL_KID_PROPS.forEach(p => (k as HTMLElement).style.removeProperty(p)));
    pill.removeAttribute("data-sd-pillpos");
}

// Полоску привязываем не к краю панели (там её может обрезать Discord), а к самой иконке:
// справа — в 6px от правого края иконки, снизу — в 6px под иконкой. Положение иконки берём из вёрстки
// (offsetLeft/offsetTop), поэтому увеличение иконок при наведении замер не искажает.
interface PillGeo { x: number; y: number; w: number; h: number; }

function measurePill(pill: HTMLElement, item: HTMLElement): PillGeo | null {
    const host = pill.parentElement;
    if (!host) return null;

    // положение иконки внутри блока, в котором лежит полоска
    let x = 0;
    let y = 0;
    let cur: HTMLElement | null = item;
    while (cur && cur !== host) {
        x += cur.offsetLeft;
        y += cur.offsetTop;
        cur = cur.offsetParent as HTMLElement | null;
    }
    if (cur === host && item.offsetWidth && item.offsetHeight) {
        return { x, y, w: item.offsetWidth, h: item.offsetHeight };
    }

    // запасной вариант — по прямоугольникам
    const hr = host.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    if (!ir.width || !ir.height) return null;
    return { x: ir.left - hr.left, y: ir.top - hr.top, w: ir.width, h: ir.height };
}

function stylePill(pill: HTMLElement, pos: Position, g: PillGeo | null): void {
    const r = (n: number) => Math.round(n);
    const key = g ? `${pos}:${r(g.x)}:${r(g.y)}:${r(g.w)}:${r(g.h)}` : `${pos}:-`;
    if (pill.getAttribute("data-sd-pillpos") === key) return;
    clearPill(pill);

    if (pos !== "left") {
        const set = (p: string, v: string) => pill.style.setProperty(p, v, "important");
        set("position", "absolute");
        set("margin", "0");
        set("width", "4px");
        set("height", "48px");
        set("display", "flex");
        set("align-items", "center");
        set("justify-content", "flex-start");
        set("pointer-events", "none");

        if (pos === "right") {
            // справа от иконки (у правого края панели)
            if (g) {
                set("left", `${r(g.x + g.w + 6)}px`);
                set("top", `${r(g.y + (g.h - 48) / 2)}px`);
            } else {
                set("left", "auto");
                set("right", "4px");
                set("top", "0");
            }
            set("right", g ? "auto" : "4px");
            set("bottom", "auto");
            set("transform", "none");
        } else {
            // снизу: поворачиваем блок на 90° — высота полоски (её анимирует Discord) становится шириной,
            // а сама полоска оказывается под иконкой
            if (g) {
                set("left", `${r(g.x + g.w / 2)}px`);
                set("top", `${r(g.y + g.h + 6)}px`);
            } else {
                set("left", "50%");
                set("top", "calc(100% + 4px)");
            }
            set("right", "auto");
            set("bottom", "auto");
            set("transform", "translate(-50%,-50%) rotate(90deg)");
        }

        Array.from(pill.children).forEach(k => {
            const st = (k as HTMLElement).style;
            st.setProperty("margin", "0", "important");
            st.setProperty("width", "4px", "important");
            st.setProperty("border-radius", "4px", "important");
        });
    }
    pill.setAttribute("data-sd-pillpos", key);
}

function observe(list: Element | null) {
    if (list === observedList) return;
    listObserver?.disconnect();
    observedList = list;
    if (list) {
        listObserver ??= new MutationObserver(scheduleRetag);
        listObserver.observe(list, { childList: true, subtree: true });
    }
}

function scheduleRetag() {
    if (retagTimer !== undefined) return;
    retagTimer = setTimeout(() => {
        retagTimer = undefined;
        tagAll();
    }, 250);
}

// Контейнер «колонок» Discord: самый нижний предок панели серверов, который занимает почти всё окно.
function findRoot(nav: HTMLElement): HTMLElement | null {
    const level = settings.store.pushLevel;
    if (level > 0) {
        let el: HTMLElement = nav;
        for (let i = 0; i < level && el.parentElement; i++) el = el.parentElement;
        return el === document.body ? null : el;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    for (let el = nav.parentElement; el && el !== document.body; el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (r.width >= vw * 0.9 && r.height >= vh * 0.5) return el;
    }
    return null;
}

function updateOffsets(): void {
    if (!rootEl) return;
    const r = rootEl.getBoundingClientRect();
    const st = document.documentElement.style;
    st.setProperty("--sd-top", `${Math.max(0, Math.round(r.top))}px`);
    st.setProperty("--sd-bottom", `${Math.max(0, Math.round(window.innerHeight - r.bottom))}px`);
    st.setProperty("--sd-left", `${Math.max(0, Math.round(r.left))}px`);
    st.setProperty("--sd-right", `${Math.max(0, Math.round(window.innerWidth - r.right))}px`);
}

function tagAll(): void {
    const nav = findNav();

    if (nav !== navEl) {
        navEl?.removeEventListener("wheel", onWheel);
        navEl = nav;
        navEl?.addEventListener("wheel", onWheel, { passive: false });
    }
    syncAttr("data-sd-nav", new Set(nav ? [nav] : []));

    const root = nav ? findRoot(nav) : null;
    if (root !== rootEl) {
        rootObserver?.disconnect();
        rootEl = root;
        if (root) {
            rootObserver ??= new ResizeObserver(updateOffsets);
            rootObserver.observe(root);
        }
    }
    syncAttr("data-sd-root", new Set(root ? [root] : []));
    updateOffsets();

    const pos = settings.store.position as Position;
    observe(document.querySelector(LIST));

    const cells = new Set<HTMLElement>();
    const rows = new Set<HTMLElement>();
    const outer = new Set<HTMLElement>();
    const scrollers = new Set<HTMLElement>();
    const pills = new Set<HTMLElement>();
    const hosts = new Set<HTMLElement>();
    const pillItems = new Map<HTMLElement, HTMLElement>();

    if (nav) {
        // полоски нужны во всех режимах (цвет) и в «справа / снизу» (положение)
        nav.querySelectorAll<HTMLElement>(GUILD_ITEM).forEach(item => {
            const pill = findPill(item, nav);
            if (pill) {
                pills.add(pill);
                pillItems.set(pill, item);
                if (pill.parentElement) hosts.add(pill.parentElement);
            }
        });

        // «ряды» нужны только в горизонтальном режиме
        if (pos === "bottom") {
            nav.querySelectorAll<HTMLElement>(GUILD_ITEM).forEach(item => {
                let cell = item;
                for (let i = 0; i < 14; i++) {
                    const p = cell.parentElement;
                    if (!p || p === nav || p.matches(CELL_STOP) || p.querySelectorAll(GUILD_ITEM).length > 1) break;
                    cell = p;
                }
                cells.add(cell);
            });

            cells.forEach(cell => {
                for (let p = cell.parentElement; p && p !== nav; p = p.parentElement) rows.add(p);
            });

            const scroller = Array.from(rows).find(r => /scroller/i.test(String(r.className)));
            if (scroller) {
                scrollers.add(scroller);
                rows.forEach(r => {
                    if (r !== scroller && r.contains(scroller)) outer.add(r);
                });
            }
        }
    }

    syncAttr("data-sd-cell", cells);
    syncAttr("data-sd-row", rows);
    syncAttr("data-sd-outer", outer);
    syncAttr("data-sd-scroller", scrollers);
    syncAttr("data-sd-pill", pills);
    syncAttr("data-sd-pillhost", hosts);
    document.querySelectorAll<HTMLElement>("[data-sd-pillpos]").forEach(el => {
        if (!pills.has(el)) clearPill(el);
    });
    if (nav) {
        const list = Array.from(pills);
        if (pos === "left") {
            list.forEach(el => stylePill(el, pos, null));
        } else {
            const geos = list.map(el => measurePill(el, pillItems.get(el)!)); // сначала все замеры…
            list.forEach((el, i) => stylePill(el, pos, geos[i]));            // …потом все записи
        }
    }
    if (nav) navW = nav.offsetWidth;
}

function untagAll(): void {
    document.querySelectorAll<HTMLElement>("[data-sd-pillpos]").forEach(el => clearPill(el));
    [
        "data-sd-nav", "data-sd-root", "data-sd-cell", "data-sd-row",
        "data-sd-outer", "data-sd-scroller", "data-sd-pill", "data-sd-pillhost"
    ].forEach(a => syncAttr(a, new Set()));
}

// Раз в несколько секунд — дешёвая проверка: не пересоздал ли Discord список или контейнер,
// не сменилась ли тема (цвет фона).
function slowCheck(): void {
    const nav = findNav();
    if (
        nav !== navEl ||
        (nav && !nav.hasAttribute("data-sd-nav")) ||
        (rootEl && (!rootEl.isConnected || !rootEl.hasAttribute("data-sd-root")))
    ) {
        tagAll();
    }
    syncState();
    updateAppBg();
    if (nav) navW = nav.offsetWidth;
}

// ───────────────────────── CSS ─────────────────────────

function buildCss(): string {
    const s = settings.store;
    const pos = s.position as Position;
    const style = s.animationStyle as AnimStyle;
    const horizontal = pos === "bottom";
    const overlay = s.autoHide;
    const dur = s.animation ? s.animationSpeed : 0;
    const peek = Math.max(0, s.peekSize);
    const gap = s.edgeGap;
    const out: string[] = [];

    // «слева» без автоскрытия — штатное положение Discord (но цвет фона всё равно подгоняем)
    const fixedNav = overlay || pos !== "left";
    const T = "var(--sd-top,0px)";
    const B = "var(--sd-bottom,0px)";
    const L = "var(--sd-left,0px)";
    const R = "var(--sd-right,0px)";

    const ease = style === "spring" ? "cubic-bezier(.34,1.56,.64,1)" : "cubic-bezier(.22,1,.36,1)";
    const glass = s.glass && overlay;
    const bg = glass ? "color-mix(in srgb,var(--sd-bg) 70%,transparent)" : "var(--sd-bg)";
    const blur = glass ? "backdrop-filter:blur(18px) saturate(1.5);" : "";

    out.push(
        `${NAV}{--sd-bg:${bgValue()};` +
        `--sd-edge:color-mix(in srgb,var(--text-default,var(--text-normal,#fff)) 10%,transparent);}`
    );

    // ───── полоска-индикатор у иконки (под сторону дока + цвет темы) ─────
    // двойной атрибут — повышает специфичность, чтобы стили других плагинов не перебивали положение полоски
    const PILL = "[data-sd-pill][data-sd-pill]";
    const pillColor = s.pillColor === "accent"
        ? "var(--brand-500,var(--brand-experiment,#5865f2))"
        : "var(--text-default,var(--text-normal,var(--header-primary,#fff)))";

    out.push(`${NAV} ${PILL} > *{background-color:${pillColor} !important;}`);

    if (pos !== "left") {
        // блок, внутри которого лежит полоска, должен быть точкой отсчёта для её положения
        out.push(`${NAV} [data-sd-pillhost]{position:relative !important;}`);
    }

    if (pos === "right") {
        // полоска у правого края панели, скруглённая в сторону интерфейса
        out.push(
            `${NAV} ${PILL}{left:auto !important;right:0 !important;width:4px !important;pointer-events:none;}` +
            `${NAV} ${PILL} > *{margin:0 !important;width:4px !important;border-radius:4px 0 0 4px !important;}`
        );
    }
    if (horizontal) {
        // Оборачивающий блок полоски поворачиваем на 90°: высота, которую Discord анимирует
        // при наведении/выборе, превращается в ширину, а сама полоска оказывается под иконкой.
        out.push(
            `${NAV} ${PILL}{position:absolute !important;left:50% !important;top:calc(100% + 4px) !important;` +
            `right:auto !important;bottom:auto !important;width:4px !important;height:48px !important;margin:0 !important;` +
            `display:flex !important;align-items:center !important;justify-content:flex-start !important;pointer-events:none;` +
            `transform:translate(-50%,-50%) rotate(90deg) !important;}` +
            `${NAV} ${PILL} > *{margin:0 !important;width:4px !important;border-radius:4px !important;}`
        );
    }

    // ───── вертикальные режимы (слева / справа) ─────
    if (!horizontal) {
        if (fixedNav) {
            const geometry = pos === "left"
                ? `top:${T};bottom:${B};left:${L};right:auto;`
                : `top:${T};bottom:${B};right:${R};left:auto;`;
            const radius = pos === "left" ? "0 12px 12px 0" : "12px 0 0 12px";
            out.push(
                `${NAV}{position:fixed !important;z-index:999;margin:0 !important;${geometry}width:${SIZE}px;height:auto;` +
                `background:${bg} !important;${blur}${overlay ? `border-radius:${radius};` : ""}}`
            );
        } else if (s.bgSource !== "native" || s.customBg.trim()) {
            // штатное положение слева, но фон — под интерфейс
            out.push(`${NAV}{background:${bg} !important;}`);
        }
    }

    // ───── горизонтальный режим (снизу): компактный док ─────
    if (horizontal) {
        const edge = "bottom";
        const opposite = "top";
        const align = "flex-end";
        const total = DOCK + HEADROOM;
        const edgeValue = `calc(${B} + ${gap}px)`;
        const width = s.dockCentered
            ? `left:${L};right:${R};margin:0 auto !important;width:fit-content;max-width:calc(100vw - 24px);`
            : `left:calc(${L} + 12px);right:calc(${R} + 12px);margin:0 !important;width:auto;`;
        const m = Math.max(0, s.iconTightness);

        out.push(`
${NAV}{position:fixed !important;z-index:999;${edge}:${edgeValue};${opposite}:auto;${width}
height:${total}px !important;display:flex !important;flex-direction:row !important;align-items:${align} !important;
background:transparent !important;border:0 !important;box-shadow:none !important;padding:0 !important;
overflow:visible !important;pointer-events:none;}
${NAV}::before{content:"";position:absolute;left:0;right:0;${edge}:0;height:${DOCK}px;border-radius:20px;
background:${bg};${blur}box-shadow:0 0 0 1px var(--sd-edge),0 4px 14px rgba(0,0,0,.3);pointer-events:none;z-index:0;}
${NAV} > *{position:relative;z-index:1;}
${NAV} [data-sd-row]{display:flex !important;flex-direction:row !important;align-items:${align} !important;
height:100% !important;width:max-content !important;max-width:none !important;flex:0 0 auto !important;
margin:0 !important;padding:0 !important;overflow:visible !important;pointer-events:none;}
${NAV} [data-sd-row][data-sd-outer]{width:auto !important;max-width:100% !important;flex:0 1 auto !important;min-width:0 !important;}
${NAV} [data-sd-row][data-sd-scroller]{width:auto !important;max-width:100% !important;flex:0 1 auto !important;min-width:0 !important;
overflow-x:auto !important;overflow-y:hidden !important;overscroll-behavior:contain;scrollbar-width:none;box-sizing:border-box;
padding:0 12px 10px !important;}
${NAV} [data-sd-row][data-sd-scroller]::-webkit-scrollbar{display:none;}
${NAV} [data-sd-row] [data-sd-cell]{pointer-events:auto;flex:0 0 auto !important;margin:0 -${m}px !important;}
${NAV} [class*="unreadMentionsBar"]{display:none !important;}
${NAV} [class*="guildSeparator"]{width:2px !important;height:32px !important;margin:0 6px !important;}
`);
    }

    // ───── сдвиг интерфейса ─────
    const pushVal = horizontal ? DOCK + gap : SIZE;
    const padSide = `padding-${pos}`;

    if (!overlay && pos !== "left") {
        out.push(`[data-sd-root]{box-sizing:border-box !important;${padSide}:${pushVal}px !important;}`);
    }
    if (overlay && s.pushMode !== "off") {
        const tr = s.pushMode === "smooth" && dur > 0 ? `transition:${padSide} ${dur}ms ${ease};` : "";
        out.push(`[data-sd-root]{box-sizing:border-box !important;${tr}}`);
        out.push(`html[data-sd-open] [data-sd-root]{${padSide}:${pushVal}px !important;}`);
    }

    // ───── автоскрытие + анимации ─────
    if (overlay) {
        const origin = {
            left: "left center", right: "right center", bottom: "center bottom"
        }[pos];

        let slideHidden: string;
        if (horizontal) {
            const n = gap + DOCK - peek;
            slideHidden = peek > 0
                ? `translateY(calc(${B} + ${n}px))`
                : `translateY(calc(100% + ${gap}px + ${B}))`;
        } else {
            const offset = pos === "left"
                ? `calc(-100% - ${L} + ${peek}px)`
                : `calc(100% + ${R} - ${peek}px)`;
            slideHidden = `translateX(${offset})`;
        }

        let hidden: string;
        switch (style) {
            case "fade":
                hidden = "opacity:0;visibility:hidden;";
                break;
            case "zoom":
                hidden = `transform:scale(.85);transform-origin:${origin};opacity:0;visibility:hidden;`;
                break;
            default: // slide, spring
                hidden = `transform:${slideHidden};${peek === 0 ? "visibility:hidden;" : ""}`;
        }

        const transClose = dur > 0
            ? `transition:transform ${dur}ms ${ease},opacity ${dur}ms ease,visibility 0s linear ${dur}ms;`
            : "transition:none;";
        const transOpen = dur > 0
            ? `transition:transform ${dur}ms ${ease},opacity ${dur}ms ease,visibility 0s linear 0s;`
            : "transition:none;";

        out.push(`html[data-sd-hide] ${NAV}{${hidden}transform-origin:${origin};${transClose}${horizontal ? "" : "pointer-events:none;"}}`);
        out.push(
            `html[data-sd-hide][data-sd-open] ${NAV}{transform:none;opacity:1;visibility:visible;${horizontal ? "" : "pointer-events:auto;"}${transOpen}` +
            `${horizontal ? "" : "box-shadow:0 0 0 1px var(--sd-edge),0 0 18px rgba(0,0,0,.4);"}}`
        );
        if (horizontal) {
            out.push(`html[data-sd-hide]:not([data-sd-open]) ${NAV} [data-sd-cell]{pointer-events:none !important;}`);
        }
    }

    return out.join("\n");
}

function applyCss() {
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.append(styleEl);
    }
    styleEl.textContent = buildCss();
}

function refresh() {
    applyCss();
    tagAll();
    updateAppBg();
    pinned = false;
    clearTimers();
    setOpen(false);
}

// ───────────────────────── курсор: появление / скрытие ─────────────────────────

function edgeDistance(e: MouseEvent, pos: Position): number {
    switch (pos) {
        case "left": return e.clientX;
        case "right": return window.innerWidth - e.clientX;
        case "bottom": return window.innerHeight - e.clientY;
    }
}

function inDockSpan(e: MouseEvent, margin: number): boolean {
    if (!settings.store.dockCentered) return true;
    return Math.abs(e.clientX - window.innerWidth / 2) <= navW / 2 + margin;
}

function menuBlocking(): boolean {
    return settings.store.keepOnMenu && menuOpen && !!document.querySelector('[role="menu"]');
}

function scheduleHide() {
    if (hideTimer !== undefined) return;
    hideTimer = setTimeout(() => {
        hideTimer = undefined;
        if (!menuBlocking()) setOpen(false);
    }, settings.store.hideDelay);
}

function onMouseMove(e: MouseEvent) {
    const s = settings.store;
    if (!s.autoHide || pinned) return;

    const pos = s.position as Position;
    const horizontal = pos === "bottom";
    const d = edgeDistance(e, pos);
    const trigger = Math.max(s.triggerSize, s.peekSize);

    const inTrigger = d <= trigger && e.buttons === 0 &&
        (!horizontal || s.triggerArea === "edge" || inDockSpan(e, s.triggerSpread));

    if (!visible) {
        if (inTrigger) {
            if (showTimer === undefined) {
                showTimer = setTimeout(() => {
                    showTimer = undefined;
                    setOpen(true);
                }, s.showDelay);
            }
        } else if (showTimer !== undefined) {
            clearTimeout(showTimer);
            showTimer = undefined;
        }
        return;
    }

    const inside = horizontal
        ? d <= s.edgeGap + DOCK + 44 && inDockSpan(e, 24)
        : d <= SIZE + 24;
    pointerInside = inside || inTrigger;

    if (pointerInside) {
        if (hideTimer !== undefined) {
            clearTimeout(hideTimer);
            hideTimer = undefined;
        }
    } else if (!menuBlocking()) {
        scheduleHide();
    }
}

function onDragOver() {
    if (!visible || hideTimer === undefined) return;
    clearTimeout(hideTimer);
    hideTimer = undefined;
}

function onLeaveWindow() {
    clearTimeout(showTimer);
    showTimer = undefined;
    pointerInside = false;
    if (visible && !pinned && settings.store.autoHide && !menuBlocking()) scheduleHide();
}

function onMouseOut(e: MouseEvent) {
    if (!e.relatedTarget) onLeaveWindow();
}

function forceHide() {
    clearTimers();
    pointerInside = false;
    if (visible && !pinned) setOpen(false);
    else syncState();
}

function onWindowFocus() {
    syncState();
    updateAppBg();
    pointerInside = false;
    clearTimeout(showTimer);
    showTimer = undefined;
    if (visible && !pinned && settings.store.autoHide) scheduleHide();
}

function onVisibility() {
    if (document.hidden) forceHide();
    else onWindowFocus();
}

function onMenuOpen() {
    menuOpen = true;
}

function onMenuClose() {
    menuOpen = false;
    if (visible && !pinned && settings.store.autoHide && !pointerInside) scheduleHide();
}

function onKeyDown(e: KeyboardEvent) {
    if (!settings.store.hotkey || !settings.store.autoHide) return;
    if (e.ctrlKey && e.altKey && e.code === "KeyG") {
        e.preventDefault();
        e.stopPropagation();
        pinned = !pinned;
        clearTimers();
        setOpen(pinned);
    }
}

// ───────────────────────── плавная прокрутка колесом ─────────────────────────

let wheelTarget = 0;
let wheelRaf = 0;

function wheelStep() {
    const sc = document.querySelector<HTMLElement>("[data-sd-scroller]");
    if (!sc) {
        wheelRaf = 0;
        return;
    }
    const diff = wheelTarget - sc.scrollLeft;
    if (Math.abs(diff) < 1) {
        sc.scrollLeft = wheelTarget;
        wheelRaf = 0;
        return;
    }
    let step = diff * 0.22;
    if (Math.abs(step) < 1) step = Math.sign(diff);
    sc.scrollLeft += step;
    wheelRaf = requestAnimationFrame(wheelStep);
}

function onWheel(e: WheelEvent) {
    const s = settings.store;
    const pos = s.position as Position;
    if (pos !== "bottom" || !s.smoothWheel) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

    const sc = document.querySelector<HTMLElement>("[data-sd-scroller]");
    if (!sc) return;
    const max = sc.scrollWidth - sc.clientWidth;
    if (max <= 0) return;

    e.preventDefault();
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? sc.clientWidth : 1;
    if (!wheelRaf) wheelTarget = sc.scrollLeft;
    wheelTarget = Math.min(max, Math.max(0, wheelTarget + e.deltaY * unit));
    if (!wheelRaf) wheelRaf = requestAnimationFrame(wheelStep);
}

// ───────────────────────── плагин ─────────────────────────

export default definePlugin({
    name: "ServerDock",
    description: "Список серверов у любого края окна + автоскрытие как у панели задач Windows (совместим с HoverAnimations)",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        document.addEventListener("mousemove", onMouseMove, { passive: true });
        document.addEventListener("dragover", onDragOver, { passive: true });
        window.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("mouseout", onMouseOut, { passive: true });
        window.addEventListener("blur", forceHide);
        window.addEventListener("focus", onWindowFocus);
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("resize", updateOffsets);
        FluxDispatcher.subscribe("CONTEXT_MENU_OPEN", onMenuOpen);
        FluxDispatcher.subscribe("CONTEXT_MENU_CLOSE", onMenuClose);
        if ((settings.store.position as string) === "top") settings.store.position = "bottom";
        refresh();
        slowTimer = setInterval(slowCheck, 3000);
        // интерфейс Discord при старте может быть ещё не дорисован — повторяем определение цвета чуть позже
        bgTimer = setTimeout(updateAppBg, 1000);
    },

    stop() {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("dragover", onDragOver);
        window.removeEventListener("keydown", onKeyDown, true);
        document.removeEventListener("mouseout", onMouseOut);
        window.removeEventListener("blur", forceHide);
        window.removeEventListener("focus", onWindowFocus);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("resize", updateOffsets);
        FluxDispatcher.unsubscribe("CONTEXT_MENU_OPEN", onMenuOpen);
        FluxDispatcher.unsubscribe("CONTEXT_MENU_CLOSE", onMenuClose);

        clearInterval(slowTimer);
        slowTimer = undefined;
        clearTimeout(retagTimer);
        retagTimer = undefined;
        clearTimeout(bgTimer);
        bgTimer = undefined;
        clearTimers();
        if (wheelRaf) cancelAnimationFrame(wheelRaf);
        wheelRaf = 0;

        navEl?.removeEventListener("wheel", onWheel);
        navEl = null;
        listObserver?.disconnect();
        listObserver = null;
        observedList = null;
        rootObserver?.disconnect();
        rootObserver = null;
        rootEl = null;
        ["--sd-top", "--sd-bottom", "--sd-left", "--sd-right", "--sd-app-bg"]
            .forEach(v => document.documentElement.style.removeProperty(v));

        untagAll();
        styleEl?.remove();
        styleEl = null;
        document.documentElement.removeAttribute("data-sd-hide");
        document.documentElement.removeAttribute("data-sd-open");
        visible = pinned = menuOpen = pointerInside = false;
    }
});