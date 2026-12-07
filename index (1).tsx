// @ts-nocheck
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { Button } from "@components/Button";
import * as Common from "@webpack/common";

// В новых версиях Vencord/Equicord `Toasts` убрали из @webpack/common, а showToast теперь функция самого Discord.
// Поэтому уведомления вызываем безопасно: типы берём у Discord, если получится, иначе показываем обычное уведомление.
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

const CACHE_KEY = "PluginTranslatorRU:cache:v1";
const HAS_RU = /[А-Яа-яЁё]/;

// Готовые переводы известных плагинов (по названию). Остальные переводятся через интернет и запоминаются.
const BUILTIN: Record<string, string> = {
    AccountPanelServerProfile: "Правый клик по панели аккаунта внизу слева открывает ваш профиль на текущем сервере.",
    AddAttachments: "Позволяет добавлять новые вложения при редактировании сообщений.",
    AdvancedPermissions: "Показывает карточку расширенных прав по умолчанию.",
    AltKrispSwitch: "Переключатель шумоподавления переключает между «Нет» и Krisp вместо Krisp и «Стандартное».",
    AlwaysAnimate: "Анимирует всё, что можно анимировать.",
    AlwaysExpandProfiles: "Всегда раскрывает всплывающие профили до полного окна.",
    AlwaysExpandRoles: "Всегда раскрывает список ролей в профиле.",
    MessageLogger: "Временно сохраняет удалённые и изменённые сообщения.",
    ShowHiddenChannels: "Показывает каналы, к просмотру которых у вас нет доступа.",
    PermissionsViewer: "Показывает права пользователя или канала и роли сервера.",
    ImageZoom: "Позволяет приближать картинки и гифки: колесо мыши — зум, Shift + колесо — размер линзы.",
    ViewRaw: "Показывает исходный текст и данные сообщения, канала или сервера.",
    ReverseImageSearch: "Добавляет в меню картинки поиск по изображению в разных сервисах.",
    BetterFolders: "Улучшает работу папок серверов.",
    PinDMs: "Позволяет закреплять личные чаты вверху списка.",
    SilentTyping: "Скрывает от других, что вы печатаете сообщение.",
    ClearURLs: "Убирает из ссылок отслеживающие параметры.",
    CallTimer: "Показывает таймер длительности звонка.",
    MemberCount: "Показывает число участников и тех, кто онлайн, в списке участников сервера.",
    VolumeBooster: "Позволяет поднять громкость пользователей выше 200%.",
    Translate: "Позволяет переводить сообщения и свои тексты.",
    SpotifyControls: "Добавляет управление Spotify в панель пользователя.",
    FakeNitro: "Позволяет стримить в качестве Nitro, отправлять эмодзи и стикеры без Nitro и использовать клиентские темы.",
    NoTrack: "Отключает аналитику и отчёты о сбоях Discord.",
    QuickReply: "Быстрый ответ на сообщения с помощью клавиатуры.",
    Experiments: "Открывает доступ к экспериментам Discord.",
    GameActivityToggle: "Добавляет кнопку включения и отключения показа игры в статусе.",
    PronounDB: "Показывает местоимения пользователей рядом с именами (данные из PronounDB).",
    WebContextMenus: "Возвращает в веб-версию контекстные действия приложения.",
    PlatformIndicators: "Показывает значок платформы (ПК, телефон, веб), с которой пользователь онлайн.",
    ShowAllRoles: "Показывает все роли в профиле пользователя.",
    UserVoiceShow: "Показывает значок рядом с пользователем, если он сидит в голосовом канале.",
    WhoReacted: "Показывает аватарки тех, кто поставил реакцию.",
    TypingIndicator: "Показывает, кто печатает, на значке канала.",
    NoReplyMention: "Отключает упоминание автора при ответе по умолчанию.",
    FavoriteEmojiFirst: "Ставит избранные эмодзи в начало списка.",
    MutualGroupDMs: "Показывает общие групповые чаты в профиле.",
    ReadAllNotificationsButton: "Добавляет кнопку «Прочитать всё» для уведомлений.",
    BetterSessions: "Улучшает список сессий: подписи устройств и сохранение названий.",
    CustomRPC: "Позволяет задать собственный статус активности (Rich Presence).",
    ShowMeYourName: "Показывает ник и имя пользователя вместе.",
    Unindent: "Убирает лишние отступы в блоках кода.",
    ShikiCodeblocks: "Подсвечивает код в сообщениях.",
    SendTimestamps: "Помогает вставлять временные метки Discord в сообщение.",
    NoDevtoolsWarning: "Убирает предупреждение при открытии DevTools.",
    SortFriendRequests: "Показывает дату заявок в друзья и сортирует их.",
    AlwaysTrust: "Убирает всплывающие предупреждения о недоверенных доменах и подозрительных файлах.",
};

const settings = definePluginSettings({
    useOnline: {
        type: OptionType.BOOLEAN,
        description: "Переводить остальные описания через интернет (Google Translate). Переводы запоминаются и больше не запрашиваются",
        default: true,
    },
    domMode: {
        type: OptionType.BOOLEAN,
        description: "Переводить карточки прямо на странице плагинов (работает, даже если список плагинов недоступен). Оригинал виден во всплывающей подсказке",
        default: true,
    },
    translateOptions: {
        type: OptionType.BOOLEAN,
        description: "Переводить также описания настроек плагинов (их очень много, первый перевод займёт несколько минут)",
        default: false,
    },
    showOriginal: {
        type: OptionType.BOOLEAN,
        description: "Показывать оригинал на английском под переводом (только для способа через список плагинов)",
        default: false,
    },
    actions: {
        type: OptionType.COMPONENT,
        component: () => (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ opacity: 0.8, whiteSpace: "pre-line" }}>{statusText()}</div>
                <div style={{ display: "flex", gap: 8 }}>
                    <Button onClick={() => retranslate(false)}>Перевести заново</Button>
                    <Button variant="dangerPrimary" onClick={() => retranslate(true)}>
                        Очистить запомненные переводы и перевести заново
                    </Button>
                </div>
                <div style={{ opacity: 0.7, fontSize: 12 }}>
                    Чтобы увидеть перевод, закрой и снова открой страницу плагинов.
                </div>
            </div>
        ),
    },
});

// ───────── Состояние ─────────

type Task = { obj: any; key: string; text: string; pluginName: string; isPluginDesc: boolean; };

let cache: Record<string, string> = {};
const originals = new Map<any, Map<string, string>>(); // объект -> (поле -> английский оригинал)
let runId = 0;
let gen = 0; // меняется при выключении плагина: прерывает все ожидающие переводы
let stats = { total: 0, done: 0, failed: 0, running: false, plugins: 0, dom: 0 };
let problems = { noNative: false, noPlugins: false, limited: 0, failed: 0, lastStatus: null as number | null, lastError: "" };

let GAP_MS = 150;
let BACKOFF_MS = 30000;
let MAX_PARALLEL = 3;
let MAX_LIMIT_HITS = 3;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const getNative = () => (globalThis.VencordNative ?? globalThis.EquicordNative)?.pluginHelpers?.PluginTranslatorRU;

function getPlugins(): Record<string, any> {
    for (const root of [globalThis.Vencord, globalThis.Equicord]) {
        const p = root?.Plugins?.plugins;
        if (p && typeof p === "object") return p;
    }
    return {};
}

function problemText() {
    if (problems.noNative) return "Не найдена native-часть плагина (файл native.ts): выполни pnpm build и полностью перезапусти Discord. Готовые переводы при этом работают.";
    if (problems.limited > MAX_LIMIT_HITS || (problems.failed && [429, 503].includes(problems.lastStatus as number))) return "Google временно ограничил запросы. Перевод продолжится при следующем запуске, уже переведённое сохранено.";
    if (problems.failed && problems.lastStatus === 0) return `Нет ответа от Google Translate${problems.lastError ? ` (${problems.lastError})` : ""}. Проверь интернет или VPN.`;
    if (problems.failed) return `Google Translate ответил ошибкой ${problems.lastStatus}.`;
    return "";
}

function statusText() {
    const lines = [
        `Плагинов в списке: ${stats.plugins}${stats.plugins ? "" : " (список недоступен, работает перевод карточек на странице)"}`,
    ];
    if (stats.running) lines.push(`Идёт перевод: ${stats.done} из ${stats.total}${stats.failed ? `, не удалось: ${stats.failed}` : ""}…`);
    else if (stats.total) lines.push(`Готово: переведено ${stats.done} из ${stats.total}${stats.failed ? `, не удалось: ${stats.failed} (останутся на английском)` : ""}.`);
    lines.push(`Карточек переведено на странице: ${stats.dom}`);
    const p = problemText();
    if (p) lines.push("⚠ " + p);
    return lines.join("\n");
}

// ───────── Перевод через интернет (общая очередь) ─────────

let domTimer: any = null;
let saveTimer: any = null;
function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        DataStore.set(CACHE_KEY, cache).catch(() => { });
    }, 2000);
}

const inflight = new Map<string, Promise<string | null>>();
const failedAt = new Map<string, number>(); // текст -> когда последний раз не получилось (повторяем не чаще раза в минуту)
const RETRY_AFTER_MS = 60000;
let active = 0;
const waiters: (() => void)[] = [];
let blockedUntil = 0;

async function acquire() {
    if (active >= MAX_PARALLEL) await new Promise<void>(r => waiters.push(r));
    active++;
}
function release() {
    active--;
    waiters.shift()?.();
}

async function doTranslate(text: string, myGen: number): Promise<string | null> {
    const native = getNative();
    if (!native?.translateText) {
        problems.noNative = true;
        return null;
    }

    await acquire();
    try {
        if (myGen !== gen) return null;
        const wait = blockedUntil - Date.now();
        if (wait > 0) await sleep(wait);

        let res = await native.translateText(text);
        if (res?.status === 429 || res?.status === 503) {
            problems.limited++;
            if (problems.limited > MAX_LIMIT_HITS) return null;
            blockedUntil = Date.now() + BACKOFF_MS;
            await sleep(BACKOFF_MS);
            if (myGen !== gen) return null;
            res = await native.translateText(text);
        }

        if (res?.text) {
            cache[text] = res.text;
            scheduleSave();
            return res.text;
        }
        problems.failed++;
        problems.lastStatus = res?.status ?? -1;
        problems.lastError = res?.error ?? "";
        return null;
    } finally {
        await sleep(GAP_MS);
        release();
    }
}

function translate(text: string): Promise<string | null> {
    if (cache[text]) return Promise.resolve(cache[text]);
    if (!settings.store.useOnline) return Promise.resolve(null);
    if (Date.now() - (failedAt.get(text) ?? 0) < RETRY_AFTER_MS) return Promise.resolve(null);

    let p = inflight.get(text);
    if (!p) {
        p = doTranslate(text, gen)
            .then(ru => {
                if (!ru) failedAt.set(text, Date.now());
                return ru;
            })
            .finally(() => inflight.delete(text));
        inflight.set(text, p);
    }
    return p;
}

// ───────── Способ 1: подмена описаний в списке плагинов ─────────

function remember(obj: any, key: string) {
    let m = originals.get(obj);
    if (!m) originals.set(obj, (m = new Map()));
    if (!m.has(key)) m.set(key, obj[key]);
    return m.get(key)!;
}

function restoreAll() {
    for (const [obj, fields] of originals) {
        for (const [key, value] of fields) {
            try { obj[key] = value; } catch { }
        }
    }
}

function collect(): Task[] {
    const tasks: Task[] = [];
    const plugins = getPlugins();
    stats.plugins = Object.keys(plugins).length;

    for (const [name, plugin] of Object.entries(plugins)) {
        const push = (obj: any, isPluginDesc: boolean) => {
            if (typeof obj?.description !== "string") return;
            const text = remember(obj, "description");
            if (!text || text.length < 4 || HAS_RU.test(text)) return;
            tasks.push({ obj, key: "description", text, pluginName: name, isPluginDesc });
        };
        push(plugin, true);

        if (settings.store.translateOptions && plugin.options && typeof plugin.options === "object") {
            for (const opt of Object.values(plugin.options)) push(opt, false);
        }
    }
    return tasks;
}

function apply(task: Task, ru: string) {
    task.obj[task.key] = settings.store.showOriginal ? `${ru}\n(${task.text})` : ru;
}

async function run() {
    const id = ++runId;
    failedAt.clear(); // ручной перезапуск пробует заново всё
    problems = { noNative: false, noPlugins: false, limited: 0, failed: 0, lastStatus: null, lastError: "" };
    const tasks = collect();
    stats = { ...stats, total: tasks.length, done: 0, failed: 0, running: true };

    const pending: Task[] = [];
    for (const t of tasks) {
        const ru = (t.isPluginDesc && BUILTIN[t.pluginName]) || cache[t.text];
        if (ru) {
            apply(t, ru);
            stats.done++;
        } else {
            pending.push(t);
        }
    }

    if (pending.length) {
        const byText = new Map<string, Task[]>();
        for (const t of pending) byText.set(t.text, [...(byText.get(t.text) ?? []), t]);

        await Promise.all([...byText].map(async ([text, group]) => {
            const ru = await translate(text);
            if (id !== runId) return;
            if (ru) {
                group.forEach(t => apply(t, ru));
                stats.done += group.length;
            } else {
                stats.failed += group.length;
            }
        }));
    }

    if (id !== runId) return;
    stats.running = false;
    await DataStore.set(CACHE_KEY, cache).catch(() => { });

    const msg = problemText();
    if (stats.total) {
        showToast(
            msg
                ? `Перевод плагинов: ${msg}`
                : `Описания плагинов переведены (${stats.done} из ${stats.total}).${stats.failed ? ` Не удалось: ${stats.failed}.` : ""} Открой страницу плагинов заново`,
            msg ? ToastType.FAILURE : ToastType.SUCCESS
        );
    }
}

async function retranslate(clearCache: boolean) {
    restoreAll();
    if (clearCache) {
        cache = {};
        await DataStore.del(CACHE_KEY).catch(() => { });
    }
    showToast("Перевод описаний запущен", ToastType.MESSAGE);
    await run();
}

// ───────── Способ 2: перевод карточек прямо на странице плагинов ─────────

const written = new WeakMap<Text, string>();
const SWITCH_SEL = '[role="switch"], input[type="checkbox"]';
const isPluginsPage = () => !!document.querySelector('input[placeholder*="Search for a plugin" i]');

// Карточка — ближайший предок переключателя, внутри которого уже есть текст описания и только один переключатель
function findCard(sw: Element): Element | null {
    let el = sw.parentElement;
    for (let i = 0; el && i < 8; i++, el = el.parentElement) {
        if (el.querySelectorAll(SWITCH_SEL).length !== 1) return null;
        if (cardTextNodes(el).length >= 2) return el;
    }
    return null;
}

function cardTextNodes(card: Element): Text[] {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.nodeValue?.trim()) continue;
        if (n.parentElement?.closest('button, [role="button"], [role="tooltip"]')) continue;
        nodes.push(n as Text);
    }
    return nodes;
}

// Уже просмотренные карточки: переключатель -> (карточка, её текст на момент просмотра).
// Если текст карточки не изменился, пропускаем её — не ищем карточку и не обходим текстовые узлы заново.
const seen = new WeakMap<Element, { card: Element; sig: string; }>();

function scanDom() {
    if (document.hidden || !settings.store.domMode || !isPluginsPage()) return;

    for (const sw of Array.from(document.querySelectorAll(SWITCH_SEL))) {
        const prev = seen.get(sw);
        if (prev && prev.card.isConnected && prev.card.textContent === prev.sig) continue;

        const card = prev?.card.isConnected ? prev.card : findCard(sw);
        if (!card) continue;
        seen.set(sw, { card, sig: card.textContent ?? "" });

        const nodes = cardTextNodes(card);
        const desc = nodes.reduce((best, n) => (n.nodeValue!.trim().length > (best?.nodeValue!.trim().length ?? 0) ? n : best), null as Text | null);
        if (!desc) continue;

        const orig = desc.nodeValue!.trim();
        if (written.get(desc) === desc.nodeValue) continue; // это наш перевод
        if (orig.length < 12 || HAS_RU.test(orig) || !/[A-Za-z]{3,}/.test(orig)) continue;

        const name = nodes.map(n => n.nodeValue!.trim()).find(t => BUILTIN[t]);
        const put = (ru: string) => {
            if (!desc.isConnected || desc.nodeValue!.trim() !== orig) return; // карточка уже перерисована
            desc.nodeValue = ru;
            written.set(desc, ru);
            seen.delete(sw); // текст карточки изменился — при следующем проходе пересчитаем подпись
            (card as HTMLElement).title = "Оригинал: " + orig;
            stats.dom++;
        };

        const ready = (name && BUILTIN[name]) || cache[orig];
        if (ready) put(ready);
        else translate(orig).then(ru => ru && put(ru));
    }
}

export default definePlugin({
    name: "PluginTranslatorRU",
    description: "Переводит описания плагинов (и по желанию настроек) на русский прямо на странице плагинов",
    authors: [{ name: "you", id: 0n }],
    settings,

    async start() {
        gen++;
        stats.dom = 0;
        cache = (await DataStore.get(CACHE_KEY).catch(() => null)) ?? {};
        domTimer = setInterval(scanDom, 1500);
        run();
    },

    stop() {
        gen++;
        runId++;
        clearInterval(domTimer);
        stats.running = false;
        restoreAll();
        originals.clear();
    },
});