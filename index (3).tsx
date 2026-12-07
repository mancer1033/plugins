// @ts-nocheck
import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { NavigationRouter } from "@webpack/common";
import { Button } from "@components/Button";
import * as Common from "@webpack/common";

// В новых версиях Vencord/Equicord `Toasts` убрали из @webpack/common, а showToast теперь функция самого Discord.
// Поэтому уведомления вызываем безопасно: типы берём у Discord, если получится, иначе показываем обычное уведомление.
const commonAny: any = Common;
const showToast = (message: string, type?: any) => {
    try {
        commonAny.showToast(message, type);
    } catch (e) {
        console.warn("[toast]", message, e);
    }
};

const TASK_LABELS: Record<string, string> = {
    WATCH_VIDEO: "посмотреть видео",
    WATCH_VIDEO_ON_MOBILE: "посмотреть видео",
    PLAY_ON_DESKTOP: "поиграть",
    PLAY_ON_XBOX: "поиграть",
    PLAY_ON_PLAYSTATION: "поиграть",
    STREAM_ON_DESKTOP: "стримить игру",
    PLAY_ACTIVITY: "активность в войсе",
};

const MAX_SEEN = 300;
const MAX_SEPARATE = 3; // если новых заданий больше, шлём одно общее уведомление

const settings = definePluginSettings({
    useNotification: {
        type: OptionType.BOOLEAN,
        description: "Показывать уведомление (системное или в Discord, зависит от настроек Vencord/Equicord)",
        default: true,
    },
    useToast: {
        type: OptionType.BOOLEAN,
        description: "Дополнительно показывать короткую плашку внутри Discord",
        default: false,
    },
    sound: {
        type: OptionType.BOOLEAN,
        description: "Проигрывать звук",
        default: true,
    },
    soundType: {
        type: OptionType.SELECT,
        description: "Какой звук",
        options: [
            { label: "Мягкий (две ноты)", value: "soft", default: true },
            { label: "Двойной сигнал", value: "double" },
            { label: "Тревога (три сигнала)", value: "alarm" },
            { label: "Свой звук по ссылке (ниже)", value: "custom" },
        ],
    },
    customSoundUrl: {
        type: OptionType.STRING,
        description: "Ссылка на свой звук (https://…mp3 или .wav). Если не проигрывается, будет обычный сигнал",
        default: "",
    },
    volume: {
        type: OptionType.NUMBER,
        description: "Громкость звука, 0-100",
        default: 50,
    },
    checkOnLaunch: {
        type: OptionType.BOOLEAN,
        description: "Проверять задания при каждом запуске Discord (сразу после подключения) и когда возвращаешься в окно Discord",
        default: true,
    },
    startupSummary: {
        type: OptionType.BOOLEAN,
        description: "При запуске один раз сообщать, сколько заданий сейчас доступно (так видно, что плагин работает)",
        default: true,
    },
    onlyWhenUnfocused: {
        type: OptionType.BOOLEAN,
        description: "Не уведомлять, пока окно Discord открыто и в фокусе",
        default: false,
    },
    filterWords: {
        type: OptionType.STRING,
        description: "Уведомлять только если в названии задания, игры или награды есть одно из этих слов (через запятую). Пусто — обо всех",
        default: "",
    },
    pollMinutes: {
        type: OptionType.NUMBER,
        description: "Как часто проверять новые задания, минут (от 2 до 120)",
        default: 5,
    },
    statusPanel: {
        type: OptionType.COMPONENT,
        component: () => <StatusPanel />,
    },
    // Служебные значения (в настройках не показываются)
    seen: { type: OptionType.CUSTOM, default: [] },
    initialized: { type: OptionType.CUSTOM, default: false },
});

// ───────── Состояние и статус ─────────

const stats = { rest: 0, store: 0, lastPoll: 0, lastError: "", sent: 0, restOk: false };
let restQuests: any[] = [];
let pollDone = false;
let pollTimer: any = null;
let armTimer: any = null;
let startTimer: any = null;
let retryTimer: any = null;
let connTimer: any = null;
let retryIndex = 0;
let polling = false;
let active = false; // плагин включён (после stop() запоздавшие ответы игнорируем)
const RETRY_DELAYS = [15000, 45000, 120000]; // если сервер не ответил (например, Discord ещё подключается), пробуем ещё раз
const FOCUS_RECHECK_MS = 3 * 60 * 1000;
let listeners: (() => void)[] = [];

function statusLines() {
    const t = stats.lastPoll ? new Date(stats.lastPoll).toLocaleTimeString("ru-RU") : "ещё не было";
    const lines = [
        `Последняя проверка: ${t}`,
        `Заданий найдено: через сервер Discord ${stats.restOk ? stats.rest : "—"}, в хранилище Discord ${stats.store}`,
        `Уведомлений отправлено: ${stats.sent}`,
    ];
    if (stats.lastError) lines.push(`⚠ Ошибка при проверке: ${stats.lastError}`);
    if (!stats.restOk && !stats.store && stats.lastPoll) lines.push("⚠ Задания не получены ни одним способом. Пришли этот текст разработчику плагина.");
    return lines;
}

function StatusPanel() {
    const R = commonAny.React;
    const [, force] = R.useReducer((x: number) => x + 1, 0);
    const [busy, setBusy] = R.useState(false);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ opacity: 0.85, whiteSpace: "pre-line", fontSize: 13 }}>{statusLines().join("\n")}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button disabled={busy} onClick={async () => { setBusy(true); await poll(); setBusy(false); force(); }}>Проверить сейчас</Button>
                <Button onClick={() => { notifyQuest(norm(testQuest())); force(); }}>Тест уведомления и звука</Button>
                <Button onClick={() => { showAvailableNow(); force(); }}>Показать доступные сейчас задания</Button>
            </div>
        </div>
    );
}

function testQuest() {
    return {
        id: "test-quest",
        config: {
            messages: { questName: "Тестовое задание" },
            application: { name: "Test Game" },
            rewardsConfig: { rewards: [{ messages: { name: "Тестовая награда" } }] },
            taskConfig: { tasks: { WATCH_VIDEO: {} } },
            expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(),
        },
    };
}

// ───────── Приведение заданий к одному виду ─────────
// Хранилище Discord отдаёт поля в camelCase, а ответ сервера — в snake_case, поэтому понимаем оба варианта.

const pick = (o: any, ...keys: string[]) => {
    for (const k of keys) if (o?.[k] !== undefined && o?.[k] !== null) return o[k];
    return undefined;
};

type Norm = { id: string; name: string; game: string; reward: string; task: string; expires: number | null; enrolled: boolean; completed: boolean; };

function norm(q: any): Norm {
    const cfg = pick(q, "config") ?? {};
    const msgs = pick(cfg, "messages") ?? {};
    const app = pick(cfg, "application") ?? {};
    const rewardsCfg = pick(cfg, "rewardsConfig", "rewards_config") ?? {};
    const reward = (rewardsCfg.rewards ?? [])[0]?.messages ?? {};
    const tasks = (pick(cfg, "taskConfig", "task_config", "taskConfigV2", "task_config_v2") ?? {}).tasks ?? {};
    const us = pick(q, "userStatus", "user_status");
    const exp = Date.parse(pick(cfg, "expiresAt", "expires_at") ?? "");

    return {
        id: String(q?.id ?? ""),
        name: pick(msgs, "questName", "quest_name") ?? "Новое задание",
        game: pick(app, "name") ?? pick(msgs, "gameTitle", "game_title") ?? "",
        reward: pick(reward, "name", "nameWithArticle", "name_with_article") ?? "",
        task: TASK_LABELS[Object.keys(tasks)[0]] ?? "",
        expires: Number.isFinite(exp) ? exp : null,
        enrolled: !!pick(us, "enrolledAt", "enrolled_at"),
        completed: !!pick(us, "completedAt", "completed_at"),
    };
}

function getQuestsStore(): any {
    try {
        const direct = (globalThis as any).Vencord?.Webpack?.findStore?.("QuestsStore");
        if (direct?.quests) return direct;
    } catch { }
    try {
        // запасной путь: ищем среди всех хранилищ то, где есть quests
        const all = commonAny.Flux?.Store?.getAll?.() ?? [];
        return all.find((s: any) => s?.quests instanceof Map && /quest/i.test(s.getName?.() ?? "")) ?? null;
    } catch {
        return null;
    }
}

function storeQuests(): any[] {
    try {
        return [...(getQuestsStore()?.quests?.values?.() ?? [])];
    } catch {
        return [];
    }
}

function allQuests(): Norm[] {
    const store = storeQuests();
    stats.store = store.length;
    const map = new Map<string, Norm>();
    for (const q of store) { const n = norm(q); if (n.id) map.set(n.id, n); }
    for (const q of restQuests) { const n = norm(q); if (n.id) map.set(n.id, n); } // ответ сервера свежее
    return [...map.values()];
}

// ───────── Звук ─────────

function tone(ctx: AudioContext, freq: number, start: number, dur: number, vol: number, type: OscillatorType = "sine") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.05);
}

async function beep(kind: string, volume: number) {
    const ctx = new AudioContext();
    await ctx.resume?.(); // в фоне и в игре контекст может быть «уснувшим»
    const t = ctx.currentTime + 0.02;
    const v = volume * 0.5;

    if (kind === "double") {
        tone(ctx, 880, t, 0.14, v, "triangle");
        tone(ctx, 880, t + 0.22, 0.14, v, "triangle");
    } else if (kind === "alarm") {
        for (let i = 0; i < 3; i++) tone(ctx, i % 2 ? 740 : 988, t + i * 0.2, 0.16, v, "square");
    } else {
        tone(ctx, 660, t, 0.18, v);
        tone(ctx, 880, t + 0.18, 0.3, v);
    }
    setTimeout(() => ctx.close().catch(() => { }), 2000);
}

async function playSound() {
    const s = settings.store;
    if (!s.sound) return;
    const volume = Math.min(1, Math.max(0, (Number(s.volume) || 0) / 100));
    if (volume === 0) return;

    if (s.soundType === "custom" && s.customSoundUrl) {
        try {
            const audio = new Audio(s.customSoundUrl);
            audio.volume = volume;
            await audio.play();
            return;
        } catch (e) {
            console.warn("[QuestNotifier] свой звук не проигрался, использую обычный сигнал", e);
        }
    }
    try {
        await beep(s.soundType === "custom" ? "soft" : s.soundType, volume);
    } catch (e) {
        console.warn("[QuestNotifier] не удалось проиграть звук", e);
    }
}

// ───────── Уведомления ─────────

function push(title: string, body: string) {
    const s = settings.store;
    if (s.useNotification) {
        try {
            showNotification({
                title,
                body,
                onClick: () => NavigationRouter.transitionTo("/quest-home"),
            });
        } catch (e) {
            console.warn("[QuestNotifier] showNotification не сработал, показываю плашку", e);
            showToast(`${title}: ${body}`);
        }
    }
    if (s.useToast) showToast(`${title}${body ? ": " + body : ""}`);
    stats.sent++;
    playSound();
}

function details(n: Norm) {
    const until = n.expires ? "до " + new Date(n.expires).toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : "";
    return [n.game, n.task && `нужно ${n.task}`, n.reward && `награда: ${n.reward}`, until].filter(Boolean).join(" • ");
}

function notifyQuest(n: Norm) {
    push(`Новое задание: ${n.name}`, details(n) || "Открой вкладку «Задания», чтобы принять его");
}

function announce(list: Norm[], summaryTitle?: string) {
    if (!list.length) return;
    if (summaryTitle || list.length > MAX_SEPARATE) {
        const names = list.slice(0, 4).map(n => n.name).join(", ") + (list.length > 4 ? "…" : "");
        push(summaryTitle ?? `Новых заданий: ${list.length}`, names);
    } else {
        list.forEach(notifyQuest);
    }
}

function showAvailableNow() {
    const quests = allQuests();
    const avail = quests.filter(isNotifiable);
    if (!avail.length) return showToast(`Сейчас нет непринятых заданий (всего найдено: ${quests.length})`);
    announce(avail, `Доступно заданий: ${avail.length}`);
}

// ───────── Поиск новых заданий ─────────

function matchesFilter(n: Norm) {
    const words = String(settings.store.filterWords ?? "").split(",").map(w => w.trim().toLowerCase()).filter(Boolean);
    if (!words.length) return true;
    const hay = [n.name, n.game, n.reward].join(" ").toLowerCase();
    return words.some(w => hay.includes(w));
}

// Сообщаем только о заданиях, которые ещё не приняты, не выполнены и не закончились
function isNotifiable(n: Norm) {
    if (n.enrolled || n.completed) return false;
    if (n.expires !== null && n.expires <= Date.now()) return false;
    return matchesFilter(n);
}

function check() {
    if (!active) return;
    const s = settings.store;
    const quests = allQuests();
    const seen = new Set<string>(s.seen ?? []);

    // Первый запуск: всё, что уже есть, считаем известным. Один раз сообщаем итог, чтобы было видно, что плагин работает.
    if (!s.initialized) {
        if (!pollDone && !quests.length) return;
        quests.forEach(q => seen.add(q.id));
        s.seen = [...seen].slice(-MAX_SEEN);
        s.initialized = true;
        if (s.startupSummary) {
            const avail = quests.filter(isNotifiable);
            if (avail.length) announce(avail, `QuestNotifier запущен. Доступно заданий: ${avail.length}`);
            else showToast("QuestNotifier запущен: новых заданий сейчас нет");
        }
        return;
    }

    const fresh = quests.filter(q => !seen.has(q.id));
    if (!fresh.length) return;

    fresh.forEach(q => seen.add(q.id));
    s.seen = [...seen].slice(-MAX_SEEN);

    if (s.onlyWhenUnfocused && document.hasFocus()) return;
    announce(fresh.filter(isNotifiable));
}

// Запрашиваем у сервера текущие задания той же командой, что использует сам Discord
async function poll() {
    if (polling) return; // не запускаем две проверки одновременно
    polling = true;
    stats.lastPoll = Date.now();
    stats.lastError = "";
    try {
        const res = await commonAny.RestAPI.get({ url: "/quests/@me" });
        const body = res?.body;
        const list = Array.isArray(body) ? body : body?.quests;
        if (!Array.isArray(list)) throw new Error("неожиданный ответ сервера");
        restQuests = list;
        stats.rest = list.length;
        stats.restOk = true;
    } catch (e) {
        stats.restOk = false;
        stats.lastError = `${e?.status ? "код " + e.status + ": " : ""}${e?.body?.message ?? e?.message ?? e}`;
        console.warn("[QuestNotifier] не удалось получить задания у сервера", e);
    } finally {
        polling = false;
        if (!active) return;
        pollDone = true;
        check();
        if (stats.restOk) {
            retryIndex = 0;
        } else if (retryIndex < RETRY_DELAYS.length) {
            clearTimeout(retryTimer);
            retryTimer = setTimeout(poll, RETRY_DELAYS[retryIndex++]);
        }
    }
}

// Проверки «при заходе в Discord»: после подключения к серверам и при возвращении в окно
function onConnectionOpen() {
    if (!settings.store.checkOnLaunch) return;
    clearTimeout(connTimer);
    connTimer = setTimeout(poll, 2000);
}

function onFocus() {
    if (settings.store.checkOnLaunch && Date.now() - stats.lastPoll > FOCUS_RECHECK_MS) poll();
}

function schedulePoll() {
    clearTimeout(pollTimer);
    const minutes = Math.min(120, Math.max(2, Number(settings.store.pollMinutes) || 5));
    pollTimer = setTimeout(async () => {
        await poll();
        schedulePoll();
    }, minutes * 60000);
}

export default definePlugin({
    name: "QuestNotifier",
    description: "Оповещает, когда в Discord появляется новое задание: уведомление и/или звук",
    authors: [{ name: "you", id: 0n }],
    settings,

    start() {
        active = true;
        pollDone = false;
        try {
            const store = getQuestsStore();
            store?.addChangeListener?.(check);
            if (store) listeners.push(() => store.removeChangeListener?.(check));
        } catch (e) {
            console.warn("[QuestNotifier] не удалось подписаться на изменения заданий", e);
        }
        try {
            const flux = commonAny.FluxDispatcher;
            flux?.subscribe("CONNECTION_OPEN", onConnectionOpen);
            listeners.push(() => flux?.unsubscribe("CONNECTION_OPEN", onConnectionOpen));
        } catch (e) {
            console.warn("[QuestNotifier] не удалось подписаться на подключение к Discord", e);
        }
        window.addEventListener("focus", onFocus);
        listeners.push(() => window.removeEventListener("focus", onFocus));

        retryIndex = 0;
        startTimer = setTimeout(poll, 4000); // первая проверка сразу после запуска
        armTimer = setTimeout(() => {
            pollDone = true;
            check();
        }, 30000);
        schedulePoll();
    },

    stop() {
        active = false;
        listeners.forEach(fn => { try { fn(); } catch { } });
        listeners = [];
        clearTimeout(pollTimer);
        clearTimeout(armTimer);
        clearTimeout(startTimer);
        clearTimeout(retryTimer);
        clearTimeout(connTimer);
    },
});
