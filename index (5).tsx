// @ts-nocheck
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { ChannelStore, Menu, UserStore } from "@webpack/common";
import { Button } from "@components/Button";
import * as Common from "@webpack/common";

import { hashText, looksEnglish, looksForeign, needsTranslation, splitProtected } from "./lang";

// showToast в новых версиях Vencord/Equicord — функция самого Discord, поэтому вызываем её безопасно
const commonAny: any = Common;
const showToast = (message: string) => {
    try {
        commonAny.showToast(message);
    } catch (e) {
        console.warn("[AutoTranslateRU]", message, e);
    }
};

const CACHE_KEY = "AutoTranslateRU:cache:v2";
const MAX_CACHE = 2000;
const MAX_HIDDEN = 500;
const MAX_STATES = 2000;
const MAX_PER_LOAD = 40; // при открытии канала переводим только самые новые сообщения

const settings = definePluginSettings({
    auto: {
        type: OptionType.BOOLEAN,
        description: "Переводить сообщения автоматически: текст сообщения заменяется русским переводом (текст уходит в Google Translate). Если выключить, переводить можно вручную через меню сообщения",
        default: true,
    },
    sourceMode: {
        type: OptionType.SELECT,
        description: "Что считать сообщением, которое нужно перевести",
        options: [
            { label: "Только английский (проверяется до отправки в переводчик)", value: "english", default: true },
            { label: "Любой язык, кроме русского (язык определит переводчик)", value: "any" },
        ],
    },
    translateDMs: {
        type: OptionType.BOOLEAN,
        description: "Переводить сообщения в личных чатах и групповых чатах",
        default: true,
    },
    skipOwn: {
        type: OptionType.BOOLEAN,
        description: "Не переводить свои сообщения (иначе при редактировании своего сообщения ты увидел бы русский текст)",
        default: true,
    },
    skipBots: {
        type: OptionType.BOOLEAN,
        description: "Не переводить сообщения ботов",
        default: false,
    },
    minLetters: {
        type: OptionType.NUMBER,
        description: "Минимум букв в сообщении, чтобы его переводить (короткие вроде «lol» и «ok» пропускаются)",
        default: 8,
    },
    maxChars: {
        type: OptionType.NUMBER,
        description: "Максимальная длина одного куска текста (сообщения с более длинными кусками не переводятся, чтобы не обрезать их)",
        default: 1500,
    },
    statusPanel: {
        type: OptionType.COMPONENT,
        component: () => <StatusPanel />,
    },
    // Служебные значения (в настройках не показываются)
    hiddenIds: { type: OptionType.CUSTOM, default: [] },
    mutedChannels: { type: OptionType.CUSTOM, default: [] },
});

// ───────── Состояние ─────────

type Res = { t?: string; l: string; };                       // t нет, если переводить нечего (уже русский)
type State = { original: string; translated?: string; status: "pending" | "done" | "none" | "error"; retryAt?: number; channelId?: string; };

const states = new Map<string, State>();                      // id сообщения -> что с ним сделали
let cache: Record<string, Res> = {};                          // перевод по тексту куска
const stats = { translated: 0, fromCache: 0, errors: 0, limited: 0, noNative: false, noHook: false, lastError: "" };

const getNative = () => (globalThis.VencordNative ?? globalThis.EquicordNative)?.pluginHelpers?.AutoTranslateRU;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const isHidden = (id: string) => (settings.store.hiddenIds ?? []).includes(id);

let saveTimer: any = null;
function saveCacheSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        const keys = Object.keys(cache);
        if (keys.length > MAX_CACHE) for (const k of keys.slice(0, keys.length - MAX_CACHE + 300)) delete cache[k];
        DataStore.set(CACHE_KEY, cache).catch(() => { });
    }, 3000);
}

function setState(id: string, st: State) {
    states.delete(id);
    states.set(id, st);
    if (states.size > MAX_STATES) states.delete(states.keys().next().value);
}

// ───────── Очередь переводов кусков текста ─────────

type Job = { key: string; text: string; resolve: (r: Res | null) => void; };
const queue: Job[] = [];
const inflight = new Map<string, Promise<Res | null>>();
let running = 0;
let blockedUntil = 0;
let gen = 0; // меняется при выключении плагина
const MAX_PARALLEL = 2;
const GAP_MS = 150;
const BACKOFF_MS = 30000;
const MAX_QUEUE = 300;

function translateSegment(core: string): Promise<Res | null> {
    const key = hashText(core);
    const hit = cache[key];
    if (hit) {
        stats.fromCache++;
        return Promise.resolve(hit);
    }
    const already = inflight.get(key);
    if (already) return already;

    const p = new Promise<Res | null>(resolve => {
        if (queue.length >= MAX_QUEUE) queue.shift()?.resolve(null); // самые старые уже вне экрана
        queue.push({ key, text: core, resolve });
        pump();
    }).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
}

function pump() {
    while (running < MAX_PARALLEL && queue.length) {
        const job = queue.shift()!;
        running++;
        runJob(job, gen).then(job.resolve, () => job.resolve(null)).finally(() => {
            running--;
            setTimeout(pump, GAP_MS);
        });
    }
}

async function runJob(job: Job, myGen: number): Promise<Res | null> {
    const native = getNative();
    if (!native?.translate) {
        stats.noNative = true;
        return null;
    }

    const wait = blockedUntil - Date.now();
    if (wait > 0) await sleep(wait);
    if (myGen !== gen) return null;

    let res = await native.translate(job.text);
    if (res?.status === 429 || res?.status === 503) {
        stats.limited++;
        blockedUntil = Date.now() + BACKOFF_MS * Math.min(stats.limited, 10);
        await sleep(BACKOFF_MS);
        if (myGen !== gen) return null;
        res = await native.translate(job.text);
    }
    if (myGen !== gen) return null;

    if (!res?.text) {
        stats.errors++;
        stats.lastError = res?.status ? `Google Translate ответил кодом ${res.status}` : `нет ответа от Google Translate${res?.error ? " (" + res.error + ")" : ""}`;
        return null;
    }

    stats.limited = 0;
    const same = res.text.trim().toLowerCase() === job.text.trim().toLowerCase();
    const result: Res = /^ru/i.test(res.src) || same ? { l: res.src || "ru" } : { t: res.text, l: res.src };
    if (result.t) stats.translated++;
    cache[job.key] = result;
    saveCacheSoon();
    return result;
}

// ───────── Перевод сообщения целиком ─────────

// Переводит только обычный текст; код, ссылки, упоминания и эмодзи остаются на своих местах
function splitForTranslation(content: string) {
    const parts = splitProtected(content);
    const max = Math.max(100, Number(settings.store.maxChars) || 1500);
    const parsed = parts.map(p => {
        if (p.protected || !needsTranslation(p.text)) return { ...p, translate: false, core: "", pre: "", post: "" };
        const m = p.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
        return { ...p, translate: true, core: m[2], pre: m[1], post: m[3] };
    });
    const tooLong = parsed.some(p => p.translate && p.core.length > max);
    return { parsed, tooLong };
}

/** Синхронно: собирает перевод из памяти, если все куски уже известны; иначе null */
function fromCacheOnly(content: string): string | null {
    const { parsed, tooLong } = splitForTranslation(content);
    if (tooLong) return null;
    let out = "";
    for (const p of parsed) {
        if (!p.translate) { out += p.text; continue; }
        const hit = cache[hashText(p.core)];
        if (!hit) return null;
        out += p.pre + (hit.t ?? p.core) + p.post;
    }
    return out;
}

async function translateWhole(content: string): Promise<string | null> {
    const { parsed, tooLong } = splitForTranslation(content);
    if (tooLong) return content; // слишком длинное: оставляем как есть
    const out = await Promise.all(parsed.map(async p => {
        if (!p.translate) return p.text;
        const r = await translateSegment(p.core);
        return r ? p.pre + (r.t ?? p.core) + p.post : null;
    }));
    return out.includes(null) ? null : out.join("");
}

function dispatchContent(id: string, channelId: string, content: string) {
    try {
        // флаг _atr: наше собственное обновление не обрабатываем повторно
        commonAny.FluxDispatcher.dispatch({ type: "MESSAGE_UPDATE", _atr: true, message: { id, channel_id: channelId, content } });
    } catch (e) {
        console.warn("[AutoTranslateRU] не удалось обновить сообщение", e);
    }
}

function currentContent(channelId: string, id: string): string | undefined {
    try {
        return commonAny.MessageStore?.getMessage?.(channelId, id)?.content;
    } catch {
        return undefined;
    }
}

async function translateAsync(id: string, channelId: string, original: string) {
    const myGen = gen;
    const translated = await translateWhole(original);
    if (myGen !== gen) return;

    if (translated === null) {
        setState(id, { original, status: "error", retryAt: Date.now() + 60000, channelId });
        return;
    }
    if (translated === original) {
        setState(id, { original, status: "none", channelId });
        return;
    }

    // если сообщение успели отредактировать, этот перевод уже не нужен
    const cur = currentContent(channelId, id);
    if (cur !== undefined && cur !== original && cur !== translated) return;

    setState(id, { original, translated, status: "done", channelId });
    if (!isHidden(id)) dispatchContent(id, channelId, translated);
}

// ───────── Решение: нужно ли переводить сообщение ─────────

function wantsTranslation(message: any): boolean {
    const s = settings.store;
    if (!s.auto || !message?.content) return false;

    const channel = ChannelStore.getChannel(message.channel_id);
    if (!channel) return false;
    if (!s.translateDMs && (channel.type === 1 || channel.type === 3)) return false; // личные и групповые чаты
    if ((s.mutedChannels ?? []).includes(channel.id)) return false;
    if (s.skipOwn && message.author?.id === UserStore.getCurrentUser()?.id) return false;
    if (s.skipBots && message.author?.bot) return false;

    const min = Math.max(3, Number(s.minLetters) || 8);
    return s.sourceMode === "any" ? looksForeign(message.content, min) : looksEnglish(message.content, min);
}

/** Вызывается для каждого сообщения, которое Discord собирается сохранить: подменяет текст на перевод */
function processMessage(m: any, force = false) {
    const id = m?.id;
    const content = m?.content;
    if (!id || typeof content !== "string" || !content) return;

    const st = states.get(id);
    if (st) {
        // Пришёл оригинал (перезагрузка канала, обновление превью ссылок): возвращаем перевод
        if (st.original === content) {
            if (st.translated && !isHidden(id)) m.content = st.translated;
            if (st.status !== "error" || (st.retryAt ?? 0) > Date.now()) return;
        } else if (st.translated === content) {
            return; // это наш перевод
        } else {
            states.delete(id); // сообщение отредактировали
        }
    }

    if (isHidden(id) || (!force && !wantsTranslation(m))) return;

    const cached = fromCacheOnly(content);
    if (cached !== null) {
        if (cached !== content) {
            setState(id, { original: content, translated: cached, status: "done", channelId: m.channel_id });
            m.content = cached;
        } else {
            setState(id, { original: content, status: "none", channelId: m.channel_id });
        }
        return;
    }

    setState(id, { original: content, status: "pending", channelId: m.channel_id });
    translateAsync(id, m.channel_id, content);
}

// Новые сообщения первыми: они видны на экране
const idNewerFirst = (a: any, b: any) => (String(a.id).length - String(b.id).length) || (String(a.id) < String(b.id) ? 1 : -1);

function handleAction(action: any) {
    if (!action || action._atr) return;
    switch (action.type) {
        case "MESSAGE_CREATE":
        case "MESSAGE_UPDATE":
            if (action.message) processMessage(action.message);
            break;
        case "LOAD_MESSAGES_SUCCESS":
            if (Array.isArray(action.messages)) {
                [...action.messages].sort(idNewerFirst).slice(0, MAX_PER_LOAD).forEach(m => processMessage(m));
            }
            break;
    }
}

// ───────── Действия из меню ─────────

function addTo(key: "hiddenIds" | "mutedChannels", value: string, cap = 1000) {
    const list = settings.store[key] ?? [];
    if (!list.includes(value)) settings.store[key] = [...list, value].slice(-cap);
}
function removeFrom(key: "hiddenIds" | "mutedChannels", value: string) {
    settings.store[key] = (settings.store[key] ?? []).filter((x: string) => x !== value);
}

function hideTranslation(message: any) {
    const st = states.get(message.id);
    addTo("hiddenIds", message.id, MAX_HIDDEN);
    if (st?.original) dispatchContent(message.id, message.channel_id, st.original); // возвращаем оригинальный текст
}

function showTranslation(message: any) {
    removeFrom("hiddenIds", message.id);
    const st = states.get(message.id);
    if (st?.translated) dispatchContent(message.id, message.channel_id, st.translated);
    else translateNow(message);
}

function translateNow(message: any) {
    removeFrom("hiddenIds", message.id);
    const original = message.content;
    states.delete(message.id);
    const cached = fromCacheOnly(original);
    if (cached !== null) {
        if (cached === original) return showToast("Сообщение уже на русском или переводить нечего");
        setState(message.id, { original, translated: cached, status: "done", channelId: message.channel_id });
        return dispatchContent(message.id, message.channel_id, cached);
    }
    setState(message.id, { original, status: "pending", channelId: message.channel_id });
    translateAsync(message.id, message.channel_id, original);
}

function toggleChannel(channelId: string) {
    if ((settings.store.mutedChannels ?? []).includes(channelId)) {
        removeFrom("mutedChannels", channelId);
        showToast("Перевод в этом канале включён для новых сообщений");
    } else {
        addTo("mutedChannels", channelId);
        showToast("Перевод в этом канале выключен для новых сообщений");
    }
}

// Возвращает все переведённые сообщения к оригиналу (при выключении плагина)
function restoreAll() {
    for (const [id, st] of states) {
        if (st.translated && st.channelId && currentContent(st.channelId, id) === st.translated) dispatchContent(id, st.channelId, st.original);
    }
}

// ───────── Перехват сообщений ─────────

let interceptor: ((action: any) => void) | null = null;

function installHook() {
    const fd = commonAny.FluxDispatcher;
    if (!fd) return false;
    interceptor = (action: any) => {
        try {
            handleAction(action);
        } catch (e) {
            console.warn("[AutoTranslateRU]", e);
        }
        // ничего не возвращаем: сообщение продолжает обычный путь
    };
    if (typeof fd.addInterceptor === "function") fd.addInterceptor(interceptor);
    else if (Array.isArray(fd._interceptors)) fd._interceptors.push(interceptor);
    else return false;
    return true;
}

function removeHook() {
    const fd = commonAny.FluxDispatcher;
    if (interceptor && Array.isArray(fd?._interceptors)) {
        const i = fd._interceptors.indexOf(interceptor);
        if (i >= 0) fd._interceptors.splice(i, 1);
    }
    interceptor = null;
}

// ───────── Панель в настройках ─────────

function StatusPanel() {
    const R = commonAny.React;
    const [, force] = R.useReducer((x: number) => x + 1, 0);
    R.useEffect(() => {
        const t = setInterval(force, 2000);
        return () => clearInterval(t);
    }, []);

    const lines = [
        `Переведено кусков: ${stats.translated} • из памяти: ${stats.fromCache} • в очереди: ${queue.length + running}`,
        `Запомнено переводов: ${Object.keys(cache).length} • сообщений с переводом сейчас: ${[...states.values()].filter(s => s.translated).length} • вернули оригинал вручную: ${(settings.store.hiddenIds ?? []).length} • каналов без перевода: ${(settings.store.mutedChannels ?? []).length}`,
    ];
    if (stats.noHook) lines.push("⚠ Не удалось подключиться к сообщениям Discord (нет перехвата событий). Пришли этот текст разработчику плагина.");
    if (stats.noNative) lines.push("⚠ Не найдена native-часть плагина: выполни pnpm build и полностью перезапусти Discord.");
    if (stats.errors) lines.push(`⚠ Ошибок: ${stats.errors}${stats.lastError ? ` (последняя: ${stats.lastError})` : ""}`);
    if (stats.limited) lines.push("⚠ Google временно ограничил запросы, перевод идёт медленнее.");

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ opacity: 0.85, whiteSpace: "pre-line", fontSize: 13 }}>{lines.join("\n")}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button onClick={() => { settings.store.hiddenIds = []; force(); }}>Снова разрешить перевод убранных сообщений</Button>
                <Button onClick={() => { settings.store.mutedChannels = []; force(); }}>Включить перевод во всех каналах</Button>
                <Button variant="dangerPrimary" onClick={() => { cache = {}; DataStore.del(CACHE_KEY).catch(() => { }); force(); }}>Очистить память переводов</Button>
            </div>
            <div style={{ opacity: 0.7, fontSize: 12 }}>
                Текст сообщений, которые переводятся, отправляется в Google Translate. Не хочешь этого для какого-то канала: ПКМ по сообщению → «Не переводить сообщения в этом канале».
                Чтобы увидеть оригинал одного сообщения: ПКМ по нему → «Убрать перевод с этого сообщения».
            </div>
        </div>
    );
}

export default definePlugin({
    name: "AutoTranslateRU",
    description: "Автоматически заменяет английский текст сообщений на русский перевод. ПКМ по сообщению: убрать перевод, перевести вручную, выключить для канала",
    authors: [{ name: "you", id: 0n }],
    settings,

    contextMenus: {
        message(children, props) {
            const message = props?.message;
            if (!message?.content) return;

            const st = states.get(message.id);
            const channelId = message.channel_id;
            const muted = (settings.store.mutedChannels ?? []).includes(channelId);

            const items = [];
            if (isHidden(message.id)) {
                items.push(<Menu.MenuItem id="vc-atr-show" key="vc-atr-show" label="Показать перевод этого сообщения" action={() => showTranslation(message)} />);
            } else if (st?.translated && st.translated === message.content) {
                items.push(<Menu.MenuItem id="vc-atr-hide" key="vc-atr-hide" label="Убрать перевод с этого сообщения" action={() => hideTranslation(message)} />);
            } else {
                items.push(<Menu.MenuItem id="vc-atr-translate" key="vc-atr-translate" label="Перевести это сообщение" action={() => translateNow(message)} />);
            }
            items.push(
                <Menu.MenuItem
                    id="vc-atr-channel"
                    key="vc-atr-channel"
                    label={muted ? "Переводить сообщения в этом канале" : "Не переводить сообщения в этом канале"}
                    action={() => toggleChannel(channelId)}
                />
            );

            children.push(<Menu.MenuSeparator key="vc-atr-sep" />, ...items);
        },
    },

    async start() {
        gen++;
        stats.noHook = false;
        cache = (await DataStore.get(CACHE_KEY).catch(() => null)) ?? {};
        states.clear();
        if (!installHook()) {
            // Dispatcher может быть ещё не готов в самый первый момент
            await sleep(1500);
            if (!installHook()) stats.noHook = true;
        }
    },

    stop() {
        removeHook();
        restoreAll();
        gen++;
        queue.splice(0).forEach(j => j.resolve(null));
        states.clear();
    },
});
