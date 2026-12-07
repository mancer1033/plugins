/*
 * PerfBoost — userplugin для Equicord: снижает нагрузку Discord на CPU/GPU/память.
 *
 * Установка: положи папку `perfBoost` в `src/userplugins/`, затем `pnpm build` и `pnpm inject`.
 *
 * Важно: плагин не ускоряет сам запуск Discord (его грузит клиент до загрузки плагинов).
 * Он уменьшает стоимость отрисовки и работы интерфейса уже во время использования, сжимает тяжёлые картинки
 * перед отправкой и скачивает вложения в несколько потоков (для этого рядом лежит native.ts).
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType, PluginNative } from "@utils/types";

// нативная часть (главный процесс Electron) — быстрое скачивание
const Native = VencordNative.pluginHelpers.PerfBoost as PluginNative<typeof import("./native")> | undefined;

const STYLE_ID = "pb-perf-style";
const COUNTER_ID = "pb-fps-counter";

// Оригинальные функции запоминаем сразу при загрузке модуля — до любых подмен
const nativeRaf = window.requestAnimationFrame.bind(window);
const nativeCancelRaf = window.cancelAnimationFrame.bind(window);

// ───────────────────────────── конфигурация и пресеты ─────────────────────────────

interface Config {
    noAnimations: boolean;
    noBlur: boolean;
    noShadows: boolean;
    pauseOnBlur: boolean;
    hideDecorations: boolean;
    staticAvatars: boolean;
    staticEmoji: boolean;
    asyncDecode: boolean;
    contentVisibility: boolean;
    fpsLimit: number;
    blurFpsLimit: number;
    pauseVideosOnBlur: boolean;
    gifOnHover: boolean;
}

const OFF: Config = {
    noAnimations: false,
    noBlur: false,
    noShadows: false,
    pauseOnBlur: false,
    hideDecorations: false,
    staticAvatars: false,
    staticEmoji: false,
    asyncDecode: false,
    contentVisibility: false,
    fpsLimit: 0,
    blurFpsLimit: 0,
    pauseVideosOnBlur: false,
    gifOnHover: false
};

const LIGHT: Partial<Config> = { pauseOnBlur: true, asyncDecode: true, pauseVideosOnBlur: true, blurFpsLimit: 15 };
const BALANCED: Partial<Config> = {
    ...LIGHT,
    noBlur: true,
    hideDecorations: true,
    staticAvatars: true,
    blurFpsLimit: 10
};
const MAX: Partial<Config> = {
    ...BALANCED,
    noAnimations: true,
    noShadows: true,
    staticEmoji: true,
    fpsLimit: 60,
    gifOnHover: true,
    blurFpsLimit: 5
};

const PRESETS: Record<string, Partial<Config>> = { light: LIGHT, balanced: BALANCED, max: MAX };

// ───────────────────────────── настройки ─────────────────────────────

function refresh(): void {
    applyAll();
}

const toggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def,
    onChange: refresh
});

const slider = (description: string, markers: number[], def: number, stick = false) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: stick,
    onChange: refresh
});

const select = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def })),
    onChange: refresh
});

const settings = definePluginSettings({
    preset: select(
        "Профиль оптимизации. Для «Свой» работают галочки ниже, в остальных профилях они игнорируются",
        [
            ["light", "Лёгкий — почти незаметно, без потери красоты"],
            ["balanced", "Сбалансированный — рекомендуется"],
            ["max", "Максимум FPS — выглядит проще, нагрузка минимальна"],
            ["custom", "Свой — настрою галочками ниже"]
        ],
        "balanced"
    ),

    // ── свои настройки (режим «Свой») ──
    noAnimations: toggle("[Свой] Отключить анимации и переходы интерфейса", false),
    noBlur: toggle("[Свой] Отключить размытие фона (backdrop-filter) — сильно нагружает GPU", true),
    noShadows: toggle("[Свой] Убрать тени (может пропасть часть обводок)", false),
    pauseOnBlur: toggle("[Свой] Ставить анимации на паузу, когда окно Discord не в фокусе", true),
    hideDecorations: toggle("[Свой] Скрыть рамки аватарок и эффекты профиля (анимированные, тяжёлые)", true),
    staticAvatars: toggle("[Свой] Статичные аватарки и иконки серверов (вместо анимированных GIF)", true),
    staticEmoji: toggle("[Свой] Статичные эмодзи (вместо анимированных)", false),
    asyncDecode: toggle("[Свой] Асинхронное декодирование картинок (меньше подвисаний при прокрутке)", true),
    contentVisibility: toggle("[Свой] ЭКСПЕРИМЕНТ: не отрисовывать сообщения вне экрана (ускоряет длинные чаты, но может обрезать кнопки над сообщением)", false),
    fpsLimit: slider("[Свой] Лимит частоты кадров интерфейса, 0 = без лимита (экспериментально)", [0, 15, 24, 30, 45, 60, 90, 120], 0, true),
    blurFpsLimit: slider("[Свой] Лимит кадров, когда окно Discord не в фокусе (сильно снижает нагрузку на CPU), 0 = без лимита", [0, 1, 2, 5, 10, 15, 30], 10, true),
    pauseVideosOnBlur: toggle("[Свой] Ставить на паузу GIF-ролики в чате, когда окно не в фокусе", true),
    gifOnHover: toggle("[Свой] ЭКСПЕРИМЕНТ: GIF-ролики в чате играют только при наведении (большая экономия CPU)", false),

    // ── отправка файлов (не зависит от профиля) ──
    compressImages: toggle("Файлы: сжимать большие картинки перед отправкой (скриншоты в PNG становятся в разы меньше → отправка быстрее). Перетаскивание с зажатым Shift не сжимает", true),
    compressThresholdMb: slider("Сжимать картинки тяжелее (МБ)", [0.5, 1, 2, 3, 5, 8], 2, true),
    compressQuality: slider("Качество сжатия (%) — чем выше, тем больше файл", [60, 70, 80, 85, 90, 95], 85, true),
    compressMaxDim: slider("Уменьшать картинки, если сторона больше (px), 0 = не уменьшать", [0, 1280, 1920, 2560, 3840], 2560, true),
    compressFormat: select(
        "Формат после сжатия",
        [
            ["webp", "WebP — меньше размер, сохраняет прозрачность"],
            ["jpeg", "JPEG — максимальная совместимость (прозрачность станет белой)"]
        ],
        "webp"
    ),

    // ── скачивание файлов (не зависит от профиля) ──
    fastDownload: toggle("Файлы: быстрое скачивание вложений в несколько потоков (кнопка «Скачать» у вложений, файл идёт в папку «Загрузки»)", true),
    downloadConnections: slider("Число потоков скачивания", [2, 4, 6, 8, 12, 16], 8, true),
    downloadMinMb: slider("Быстро качать файлы от (МБ), меньшие качаются как обычно", [2, 5, 10, 25, 50], 10, true),
    openFolder: toggle("Показывать файл в проводнике после скачивания", false),

    // ── счётчик ──
    fpsCounter: {
        type: OptionType.BOOLEAN as const,
        description: "Показывать счётчик FPS и памяти (работает с любым профилем)",
        default: false,
        onChange: refresh
    },
    fpsCounterPosition: select(
        "Положение счётчика",
        [
            ["tl", "Слева сверху"],
            ["tr", "Справа сверху"],
            ["bl", "Слева снизу"],
            ["br", "Справа снизу"]
        ],
        "tr"
    )
});

function getConfig(): Config {
    const s = settings.store;
    const preset = PRESETS[s.preset];
    if (s.preset !== "custom" && preset) return { ...OFF, ...preset };

    return {
        noAnimations: s.noAnimations,
        noBlur: s.noBlur,
        noShadows: s.noShadows,
        pauseOnBlur: s.pauseOnBlur,
        hideDecorations: s.hideDecorations,
        staticAvatars: s.staticAvatars,
        staticEmoji: s.staticEmoji,
        asyncDecode: s.asyncDecode,
        contentVisibility: s.contentVisibility,
        fpsLimit: s.fpsLimit,
        blurFpsLimit: s.blurFpsLimit,
        pauseVideosOnBlur: s.pauseVideosOnBlur,
        gifOnHover: s.gifOnHover
    };
}

// ───────────────────────────── CSS ─────────────────────────────

let styleEl: HTMLStyleElement | null = null;

function buildCss(c: Config): string {
    const parts: string[] = [];

    if (c.noAnimations) {
        parts.push(`
*, *::before, *::after {
    animation-duration: 0.001s !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001s !important;
    transition-delay: 0s !important;
    scroll-behavior: auto !important;
}`);
    }

    if (c.noBlur) {
        parts.push(`
*, *::before, *::after {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
}`);
    }

    if (c.noShadows) {
        parts.push(`
*, *::before, *::after {
    box-shadow: none !important;
    text-shadow: none !important;
}`);
    }

    if (c.pauseOnBlur) {
        parts.push(`
html.pb-blurred *, html.pb-blurred *::before, html.pb-blurred *::after {
    animation-play-state: paused !important;
}`);
    }

    if (c.hideDecorations) {
        parts.push(`
[class*="avatarDecoration"],
[class*="profileEffects"] {
    display: none !important;
}`);
    }

    if (c.contentVisibility) {
        parts.push(`
li[class*="messageListItem"] {
    content-visibility: auto;
    contain-intrinsic-size: auto 70px;
}`);
    }

    return parts.join("\n");
}

function updateStyle(c: Config): void {
    if (!styleEl) return;
    styleEl.textContent = buildCss(c);
}

// ───────────────────────────── пауза при потере фокуса ─────────────────────────────

function isAway(): boolean {
    return !document.hasFocus() || document.hidden;
}

function updateFocusClass(): void {
    const c = getConfig();
    document.documentElement.classList.toggle("pb-blurred", c.pauseOnBlur && !document.hasFocus());
    // при потере/возврате фокуса меняется лимит кадров и состояние GIF-роликов
    syncLimiter(c);
    syncVideos(c);
}

// ───────────────────────────── GIF-ролики в чате ─────────────────────────────
//
// GIF в чате — это <video loop muted>. Они декодируются постоянно и заметно грузят процессор.
// Ставим их на паузу, когда окно не в фокусе, и (по желанию) запускаем только при наведении.
// Обычные видео со звуком не трогаем.

const CHAT_VIDEOS = '[data-list-id="chat-messages"] video';

function isChatGif(v: HTMLVideoElement): boolean {
    return v.loop && v.muted && !v.controls && !!v.closest('[data-list-id="chat-messages"]');
}

function shouldHold(v: HTMLVideoElement, c: Config): boolean {
    return (c.pauseVideosOnBlur && isAway()) || (c.gifOnHover && !v.dataset.pbHover);
}

function syncVideo(v: HTMLVideoElement, c: Config): void {
    if (shouldHold(v, c)) {
        if (!v.paused) {
            v.dataset.pbHold = "1";
            v.pause();
        }
    } else if (v.dataset.pbHold) {
        delete v.dataset.pbHold;
        v.play().catch(() => undefined);
    }
}

function syncVideos(c: Config): void {
    document.querySelectorAll<HTMLVideoElement>(CHAT_VIDEOS).forEach(v => {
        if (isChatGif(v)) syncVideo(v, c);
    });
}

// Видео, которое лежит под курсором (учитываем накладки поверх ролика)
function videoAt(el: EventTarget | null): HTMLVideoElement | null {
    if (!(el instanceof Element)) return null;
    const v = el instanceof HTMLVideoElement
        ? el
        : el.closest('[class*="imageWrapper"], [class*="embedVideo"], [class*="mosaicItem"]')?.querySelector("video");
    return v && isChatGif(v) ? v : null;
}

function onVideoPlay(e: Event): void {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || !isChatGif(v)) return;
    const c = getConfig();
    if (shouldHold(v, c)) {
        v.dataset.pbHold = "1";
        v.pause();
    }
}

function onVideoOver(e: MouseEvent): void {
    const c = getConfig();
    if (!c.gifOnHover) return;
    const v = videoAt(e.target);
    if (!v || v.dataset.pbHover) return;
    v.dataset.pbHover = "1";
    syncVideo(v, c);
}

function onVideoOut(e: MouseEvent): void {
    const c = getConfig();
    if (!c.gifOnHover) return;
    const v = videoAt(e.target);
    if (!v || videoAt(e.relatedTarget) === v) return;
    delete v.dataset.pbHover;
    syncVideo(v, c);
}

function releaseVideos(): void {
    document.querySelectorAll<HTMLVideoElement>("video[data-pb-hold], video[data-pb-hover]").forEach(v => {
        const held = !!v.dataset.pbHold;
        delete v.dataset.pbHold;
        delete v.dataset.pbHover;
        if (held) v.play().catch(() => undefined);
    });
}

// ───────────────────────────── статичные картинки / async decode ─────────────────────────────

const AVATAR_PATH = /\/(avatars|icons|guilds\/\d+\/users\/\d+\/avatars)\//;
const EMOJI_PATH = /\/emojis\//;

// Анимированный URL → статичный (первый кадр). Остальные картинки не трогаем.
function toStatic(src: string, kinds: RegExp[]): string | null {
    let url: URL;
    try {
        url = new URL(src);
    } catch {
        return null;
    }

    if (url.hostname !== "cdn.discordapp.com" && url.hostname !== "media.discordapp.net") return null;
    if (!kinds.some(re => re.test(url.pathname))) return null;

    const gif = url.pathname.endsWith(".gif");
    const animatedParam = url.searchParams.get("animated") === "true";
    if (!gif && !animatedParam) return null;

    if (gif) url.pathname = url.pathname.replace(/\.gif$/, ".webp");
    url.searchParams.set("animated", "false");
    return url.toString();
}

let observer: MutationObserver | null = null;
const pending = new Set<HTMLImageElement>();
let flushTimer: number | undefined;

function processImg(img: HTMLImageElement, c: Config): void {
    if (c.asyncDecode && img.decoding !== "async") img.decoding = "async";

    if (img.dataset.pbSkip) return;
    const kinds: RegExp[] = [];
    if (c.staticAvatars) kinds.push(AVATAR_PATH);
    if (c.staticEmoji) kinds.push(EMOJI_PATH);
    if (!kinds.length || !img.src) return;

    const next = toStatic(img.src, kinds);
    if (!next) return;

    img.dataset.pbOrig = img.src;
    // если статичный вариант не загрузился — возвращаем оригинал и больше эту картинку не трогаем
    img.addEventListener("error", () => {
        const orig = img.dataset.pbOrig;
        img.dataset.pbSkip = "1";
        if (orig) img.src = orig;
    }, { once: true });
    img.src = next;
}

function flush(): void {
    flushTimer = undefined;
    const c = getConfig();
    pending.forEach(img => processImg(img, c));
    pending.clear();
}

function queueImg(img: HTMLImageElement): void {
    pending.add(img);
    if (flushTimer === undefined) flushTimer = window.setTimeout(flush, 50);
}

function onMutations(mutations: MutationRecord[]): void {
    for (const m of mutations) {
        if (m.type === "attributes") {
            if (m.target instanceof HTMLImageElement) queueImg(m.target);
            continue;
        }
        m.addedNodes.forEach(node => {
            if (!(node instanceof Element)) return;
            if (node instanceof HTMLImageElement) queueImg(node);
            else node.querySelectorAll("img").forEach(queueImg);
        });
    }
}

function revertImages(): void {
    document.querySelectorAll<HTMLImageElement>("img[data-pb-orig]").forEach(img => {
        const orig = img.dataset.pbOrig;
        delete img.dataset.pbOrig;
        delete img.dataset.pbSkip;
        if (orig && img.src !== orig) img.src = orig;
    });
}

function stopMedia(): void {
    observer?.disconnect();
    observer = null;
    if (flushTimer !== undefined) window.clearTimeout(flushTimer);
    flushTimer = undefined;
    pending.clear();
    revertImages();
}

function syncMedia(c: Config): void {
    const need = c.staticAvatars || c.staticEmoji || c.asyncDecode;

    // при любой смене настроек начинаем с чистого листа
    revertImages();

    if (!need) {
        stopMedia();
        return;
    }

    if (!observer) {
        observer = new MutationObserver(onMutations);
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["src"]
        });
    }
    document.querySelectorAll("img").forEach(queueImg);
}

// ───────────────────────────── лимит FPS ─────────────────────────────
//
// Подменяем requestAnimationFrame: все колбэки копятся в одной очереди и вызываются не чаще заданной частоты.
// Задача для всей страницы — меньше кадров анимаций (CSS-анимации, Lottie, canvas) = меньше нагрузка.

const limiter = {
    on: false,
    interval: 0,
    last: 0,
    nextId: 0,
    scheduled: false,
    queue: new Map<number, FrameRequestCallback>()
};

function pump(time: number): void {
    if (!limiter.on) {
        limiter.scheduled = false;
        return;
    }
    if (time - limiter.last < limiter.interval - 2) {
        nativeRaf(pump);
        return;
    }

    limiter.last = time;
    limiter.scheduled = false;
    const callbacks = Array.from(limiter.queue.values());
    limiter.queue.clear();
    for (const cb of callbacks) {
        try {
            cb(time);
        } catch (e) {
            console.error("[PerfBoost] rAF callback error:", e);
        }
    }
}

function limitedRaf(cb: FrameRequestCallback): number {
    const id = ++limiter.nextId;
    limiter.queue.set(id, cb);
    if (!limiter.scheduled) {
        limiter.scheduled = true;
        nativeRaf(pump);
    }
    return id;
}

function limitedCancel(id: number): void {
    if (!limiter.queue.delete(id)) nativeCancelRaf(id);
}

function stopLimiter(): void {
    if (!limiter.on) return;
    limiter.on = false;
    window.requestAnimationFrame = nativeRaf as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = nativeCancelRaf as typeof window.cancelAnimationFrame;

    // колбэки, которые не успели выполниться, отдаём обратно браузеру
    limiter.queue.forEach(cb => nativeRaf(cb));
    limiter.queue.clear();
}

function syncLimiter(c: Config): void {
    // в фоне (окно без фокуса) можно ограничить кадры сильнее — так Discord почти не грузит процессор
    let limit = c.fpsLimit;
    if (c.blurFpsLimit > 0 && isAway()) {
        limit = limit > 0 ? Math.min(limit, c.blurFpsLimit) : c.blurFpsLimit;
    }

    if (limit <= 0) {
        stopLimiter();
        return;
    }

    limiter.interval = 1000 / limit;
    if (limiter.on) return;

    limiter.on = true;
    window.requestAnimationFrame = limitedRaf as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = limitedCancel as typeof window.cancelAnimationFrame;
}

// ───────────────────────────── счётчик FPS ─────────────────────────────

let counterEl: HTMLDivElement | null = null;
let counterTimer: number | undefined;
let counterRaf = 0;
let frames = 0;

function counterLoop(): void {
    frames++;
    counterRaf = nativeRaf(counterLoop);
}

function updateCounter(): void {
    if (!counterEl) return;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number; }; }).memory;
    const mem = memory ? ` · ${Math.round(memory.usedJSHeapSize / 1048576)} МБ` : "";

    counterEl.textContent = `${frames} FPS${mem}`;
    counterEl.style.color = frames >= 50 ? "#3ba55d" : frames >= 30 ? "#faa61a" : "#ed4245";
    frames = 0;
}

function placeCounter(): void {
    if (!counterEl) return;
    const pos = settings.store.fpsCounterPosition;
    counterEl.style.top = pos.startsWith("t") ? "8px" : "auto";
    counterEl.style.bottom = pos.startsWith("b") ? "8px" : "auto";
    counterEl.style.left = pos.endsWith("l") ? "8px" : "auto";
    counterEl.style.right = pos.endsWith("r") ? "8px" : "auto";
}

function stopCounter(): void {
    if (counterRaf) nativeCancelRaf(counterRaf);
    counterRaf = 0;
    if (counterTimer !== undefined) window.clearInterval(counterTimer);
    counterTimer = undefined;
    counterEl?.remove();
    counterEl = null;
}

function syncCounter(): void {
    if (!settings.store.fpsCounter) {
        stopCounter();
        return;
    }

    if (!counterEl) {
        counterEl = document.createElement("div");
        counterEl.id = COUNTER_ID;
        Object.assign(counterEl.style, {
            position: "fixed",
            zIndex: "99999",
            pointerEvents: "none",
            padding: "3px 8px",
            borderRadius: "6px",
            background: "rgba(0, 0, 0, 0.65)",
            font: "600 12px/1.4 monospace"
        });
        document.body.appendChild(counterEl);
        frames = 0;
        counterRaf = nativeRaf(counterLoop);
        counterTimer = window.setInterval(updateCounter, 1000);
    }
    placeCounter();
}

// ───────────────────────────── уведомления ─────────────────────────────

// Собственные уведомления: не зависят от того, где в твоей версии Equicord лежит API тостов
const TOAST_HOST_ID = "pb-toast-host";
const toastTimers = new Set<number>();

function toast(message: string, kind: "success" | "failure" | "message" = "message"): void {
    try {
        let host = document.getElementById(TOAST_HOST_ID);
        if (!host) {
            host = document.createElement("div");
            host.id = TOAST_HOST_ID;
            Object.assign(host.style, {
                position: "fixed",
                bottom: "24px",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: "100000",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "8px",
                pointerEvents: "none"
            });
            document.body.appendChild(host);
        }

        const el = document.createElement("div");
        el.textContent = message;
        Object.assign(el.style, {
            padding: "10px 16px",
            borderRadius: "8px",
            color: "#fff",
            font: "500 14px/1.3 system-ui, sans-serif",
            background: kind === "success" ? "#248046" : kind === "failure" ? "#da373c" : "#2b2d31",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.4)"
        });
        host.appendChild(el);

        const timer = window.setTimeout(() => {
            toastTimers.delete(timer);
            el.remove();
            if (host && !host.childElementCount) host.remove();
        }, 3500);
        toastTimers.add(timer);
    } catch {
        // уведомления — не критично
    }
}

function clearToasts(): void {
    toastTimers.forEach(t => window.clearTimeout(t));
    toastTimers.clear();
    document.getElementById(TOAST_HOST_ID)?.remove();
}

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

// ───────────────────────────── сжатие картинок перед отправкой ─────────────────────────────
//
// Discord начинает загружать файл на сервер сразу, как только он попал в поле ввода. Поэтому подменить файл нужно
// до этого момента: перехватываем перетаскивание, вставку из буфера и выбор через диалог, сжимаем картинки и
// передаём Discord уже сжатые версии (тем же событием, но с новыми файлами).
// GIF, анимированные PNG/WebP и маленькие картинки не трогаем; если сжатие не дало выигрыша — остаётся оригинал.

const COMPRESSIBLE = new Set(["image/png", "image/jpeg", "image/webp", "image/bmp", "image/avif"]);
const REPLAY_FLAG = "__pbReplayed";

function isCandidate(file: File): boolean {
    return COMPRESSIBLE.has(file.type) && file.size >= settings.store.compressThresholdMb * 1048576;
}

function isReplayed(e: Event): boolean {
    return (e as unknown as Record<string, unknown>)[REPLAY_FLAG] === true;
}

function markReplayed<T extends Event>(e: T): T {
    Object.defineProperty(e, REPLAY_FLAG, { value: true });
    return e;
}

function hasBytes(haystack: Uint8Array, needle: string): boolean {
    const n = Array.from(needle, ch => ch.charCodeAt(0));
    outer: for (let i = 0; i <= haystack.length - n.length; i++) {
        for (let j = 0; j < n.length; j++) if (haystack[i + j] !== n[j]) continue outer;
        return true;
    }
    return false;
}

// Анимированные APNG и WebP сжимать нельзя — потеряется анимация
async function isAnimated(file: File): Promise<boolean> {
    const head = new Uint8Array(await file.slice(0, 16384).arrayBuffer());
    if (file.type === "image/png") return hasBytes(head, "acTL");
    if (file.type === "image/webp") return hasBytes(head, "ANIM") || hasBytes(head, "ANMF");
    return false;
}

async function compressImage(file: File): Promise<File> {
    const s = settings.store;
    if (await isAnimated(file)) return file;

    const bitmap = await createImageBitmap(file);
    try {
        let { width, height } = bitmap;
        const max = s.compressMaxDim;
        if (max > 0 && Math.max(width, height) > max) {
            const k = max / Math.max(width, height);
            width = Math.max(1, Math.round(width * k));
            height = Math.max(1, Math.round(height * k));
        }

        const jpeg = s.compressFormat === "jpeg";
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        if (jpeg) {
            ctx.fillStyle = "#fff"; // у JPEG нет прозрачности
            ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(bitmap, 0, 0, width, height);

        const type = jpeg ? "image/jpeg" : "image/webp";
        const blob = await canvas.convertToBlob({ type, quality: s.compressQuality / 100 });
        if (blob.size >= file.size * 0.9) return file; // выигрыш меньше 10% — не стоит

        const name = file.name.replace(/\.[^.]+$/, "") + (jpeg ? ".jpg" : ".webp");
        return new File([blob], name, { type, lastModified: file.lastModified });
    } finally {
        bitmap.close();
    }
}

async function compressAll(files: File[]): Promise<File[]> {
    const candidates = files.filter(isCandidate);
    toast(`Сжимаю картинки перед отправкой (${candidates.length})…`);

    let before = 0;
    let after = 0;
    const out: File[] = [];

    for (const file of files) {
        if (!isCandidate(file)) {
            out.push(file);
            continue;
        }
        try {
            const result = await compressImage(file);
            if (result !== file) {
                before += file.size;
                after += result.size;
            }
            out.push(result);
        } catch (e) {
            console.error("[PerfBoost] не удалось сжать", file.name, e);
            out.push(file);
        }
    }

    if (before > 0) toast(`Сжато: ${mb(before)} МБ → ${mb(after)} МБ`, "success");
    return out;
}

function toDataTransfer(files: File[], base?: DataTransfer | null): DataTransfer {
    const dt = new DataTransfer();
    files.forEach(f => dt.items.add(f));
    const text = base?.getData("text/plain");
    if (text) dt.setData("text/plain", text);
    return dt;
}

function onDropCapture(e: DragEvent): void {
    if (!settings.store.compressImages || isReplayed(e) || e.shiftKey) return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.some(isCandidate)) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    const target = e.target;
    const init = { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY };
    void compressAll(files).then(out => {
        const replay = markReplayed(new DragEvent("drop", { ...init, dataTransfer: toDataTransfer(out) }));
        target?.dispatchEvent(replay);
    });
}

function onPasteCapture(e: ClipboardEvent): void {
    if (!settings.store.compressImages || isReplayed(e)) return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (!files.some(isCandidate)) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    const target = e.target;
    const source = e.clipboardData;
    const text = source?.getData("text/plain") ?? "";
    void compressAll(files).then(out => {
        const dt = toDataTransfer(out);
        if (text) dt.setData("text/plain", text);
        const replay = markReplayed(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
        target?.dispatchEvent(replay);
    });
}

function onFileInputChange(e: Event): void {
    const input = e.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "file" || isReplayed(e)) return;
    if (!settings.store.compressImages) return;
    const files = Array.from(input.files ?? []);
    if (!files.some(isCandidate)) return;

    e.stopImmediatePropagation();

    void compressAll(files).then(out => {
        input.files = toDataTransfer(out).files;
        input.dispatchEvent(markReplayed(new Event("change", { bubbles: true })));
    });
}

// ───────────────────────────── быстрое скачивание ─────────────────────────────
//
// Перехватываем нажатие на кнопку «Скачать» у вложений. Файл качается в несколько потоков в папку «Загрузки»
// (см. native.ts). Если что-то не подошло (маленький файл, нет поддержки Range, ошибка) — запускаем обычное скачивание.

const CDN_HOSTS = ["cdn.discordapp.com", "media.discordapp.net"];

function nativeDownload(url: string, name: string): void {
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.dataset.pbSkip = "1"; // наш обработчик такую ссылку пропустит
    document.body.appendChild(a);
    a.click();
    a.remove();
}

async function startFastDownload(url: string, name: string): Promise<void> {
    const s = settings.store;
    if (!Native?.fastDownload) {
        nativeDownload(url, name);
        return;
    }

    let result: Awaited<ReturnType<typeof Native.fastDownload>>;
    try {
        result = await Native.fastDownload(url, name, s.downloadConnections, s.downloadMinMb * 1048576);
    } catch (e) {
        result = { ok: false, reason: String(e) };
    }

    if (result.ok && result.bytes) {
        const speed = result.ms ? ` · ${mb((result.bytes / result.ms) * 1000)} МБ/с` : "";
        toast(`⚡ Скачано: ${name} (${mb(result.bytes)} МБ${speed})`, "success");
        if (s.openFolder && result.path) Native.showInFolder(result.path);
        return;
    }

    // «small» и «norange» — обычная ситуация, молча качаем как раньше
    if (result.reason && result.reason !== "small" && result.reason !== "norange" && result.reason !== "host") {
        toast("Быстрое скачивание не удалось, качаю обычным способом", "failure");
    }
    nativeDownload(url, name);
}

function onDownloadClick(e: MouseEvent): void {
    if (!settings.store.fastDownload || e.defaultPrevented) return;
    if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return;

    const target = e.target;
    if (!(target instanceof Element)) return;
    const a = target.closest<HTMLAnchorElement>('a[href*="/attachments/"]');
    if (!a || a.dataset.pbSkip) return;

    // нужна именно кнопка скачивания, а не любая ссылка на вложение
    if (!a.hasAttribute("download") && !/download/i.test(a.getAttribute("class") ?? "")) return;

    let url: URL;
    try {
        url = new URL(a.href);
    } catch {
        return;
    }
    if (!CDN_HOSTS.includes(url.hostname)) return;

    e.preventDefault();
    e.stopPropagation();

    const fromPath = decodeURIComponent(url.pathname.split("/").pop() ?? "file");
    const given = a.getAttribute("download");
    void startFastDownload(a.href, given && given !== "" ? given : fromPath);
}

// ───────────────────────────── применение всех настроек ─────────────────────────────

function applyAll(): void {
    const c = getConfig();
    updateStyle(c);
    updateFocusClass();
    syncMedia(c);
    syncLimiter(c);
    syncVideos(c);
    syncCounter();
}

export default definePlugin({
    name: "PerfBoost",
    description: "Оптимизация Discord: профили производительности, снижение нагрузки на CPU, лимит FPS, статичные аватарки/эмодзи, сжатие картинок перед отправкой, быстрое скачивание файлов, счётчик FPS",
    authors: [{ name: "You", id: 0n }],
    settings,

    start() {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.appendChild(styleEl);

        window.addEventListener("focus", updateFocusClass);
        window.addEventListener("blur", updateFocusClass);
        document.addEventListener("visibilitychange", updateFocusClass);

        document.addEventListener("play", onVideoPlay, true);
        document.addEventListener("mouseover", onVideoOver, true);
        document.addEventListener("mouseout", onVideoOut, true);

        document.addEventListener("drop", onDropCapture, true);
        document.addEventListener("paste", onPasteCapture, true);
        document.addEventListener("change", onFileInputChange, true);
        document.addEventListener("click", onDownloadClick, true);

        applyAll();
    },

    stop() {
        window.removeEventListener("focus", updateFocusClass);
        window.removeEventListener("blur", updateFocusClass);
        document.removeEventListener("visibilitychange", updateFocusClass);
        document.documentElement.classList.remove("pb-blurred");

        document.removeEventListener("play", onVideoPlay, true);
        document.removeEventListener("mouseover", onVideoOver, true);
        document.removeEventListener("mouseout", onVideoOut, true);
        releaseVideos();

        document.removeEventListener("drop", onDropCapture, true);
        document.removeEventListener("paste", onPasteCapture, true);
        document.removeEventListener("change", onFileInputChange, true);
        document.removeEventListener("click", onDownloadClick, true);

        stopMedia();
        stopLimiter();
        stopCounter();
        clearToasts();

        styleEl?.remove();
        styleEl = null;
    }
});