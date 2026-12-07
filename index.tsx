// @ts-nocheck
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { ChannelStore, GuildMemberStore, GuildStore, Menu, NavigationRouter, SelectedChannelStore, UserStore } from "@webpack/common";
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

const VoiceActions = findByPropsLazy("selectChannel", "selectVoiceChannel");
const VoiceStateStore = findStoreLazy("VoiceStateStore");

const PANEL_ID = "vc-pinned-voice-panel";
const STYLE_ID = "vc-pinned-voice-style";

const settings = definePluginSettings({
    title: {
        type: OptionType.STRING,
        description: "Заголовок раздела",
        default: "Закреплённые войсы",
    },
    showGuildName: {
        type: OptionType.BOOLEAN,
        description: "Показывать название сервера под названием канала",
        default: true,
    },
    showUsers: {
        type: OptionType.BOOLEAN,
        description: "Показывать, кто сидит в канале",
        default: true,
    },
    hideEmpty: {
        type: OptionType.BOOLEAN,
        description: "Скрывать каналы, в которых никого нет",
        default: false,
    },
    showWhenEmpty: {
        type: OptionType.BOOLEAN,
        description: "Показывать раздел с подсказкой, пока ничего не закреплено",
        default: true,
    },
    maxUsers: {
        type: OptionType.NUMBER,
        description: "Сколько людей показывать в одном канале (остальные — «+N ещё»)",
        default: 8,
    },
    joinMode: {
        type: OptionType.SELECT,
        description: "Что делает клик по каналу",
        options: [
            { label: "Зайти в войс", value: "join", default: true },
            { label: "Зайти в войс и открыть сервер", value: "both" },
            { label: "Только открыть канал", value: "open" },
        ],
    },

    // ── Иконки как в Discord ──
    showStatusIcons: {
        type: OptionType.BOOLEAN,
        description: "Иконки статуса как в Discord: микрофон / наушники выключены (серый — сам, красный — сервером)",
        default: true,
    },
    showStreamBadge: {
        type: OptionType.BOOLEAN,
        description: "Красный бейдж «В ЭФИРЕ» у тех, кто стримит",
        default: true,
    },
    showVideoIcon: {
        type: OptionType.BOOLEAN,
        description: "Иконка камеры у тех, кто включил видео",
        default: true,
    },

    // ── Вид и порядок ──
    showCount: {
        type: OptionType.BOOLEAN,
        description: "Счётчик людей справа от названия канала",
        default: true,
    },
    highlightCurrent: {
        type: OptionType.BOOLEAN,
        description: "Подсвечивать зелёным войс, в котором ты сейчас сидишь",
        default: true,
    },
    compact: {
        type: OptionType.BOOLEAN,
        description: "Компактный режим (меньше отступы и аватарки)",
        default: false,
    },
    sortChannels: {
        type: OptionType.SELECT,
        description: "Порядок закреплённых каналов",
        options: [
            { label: "Как закреплял", value: "manual", default: true },
            { label: "Сначала где больше людей", value: "busiest" },
            { label: "По алфавиту", value: "alpha" },
        ],
    },
    sortUsers: {
        type: OptionType.SELECT,
        description: "Порядок людей внутри канала",
        options: [
            { label: "Как отдаёт Discord", value: "default", default: true },
            { label: "Сначала без мута", value: "unmuted" },
            { label: "По алфавиту", value: "alpha" },
        ],
    },

    // ── Уведомления ──
    notifyJoin: {
        type: OptionType.BOOLEAN,
        description: "Всплывающее уведомление, когда кто-то заходит в закреплённый войс",
        default: false,
    },
    // Служебные значения (в настройках не показываются)
    pinned: { type: OptionType.CUSTOM, default: [] },
    collapsed: { type: OptionType.CUSTOM, default: false },
});

// Раздел встаёт после первого найденного пункта (Задания, Магазин и т.д.), перед списком личных сообщений
const ANCHORS = [
    'a[href="/quest-home"]',
    'a[href="/quests"]',
    'a[href="/shop"]',
    'a[href="/store"]',
    'a[href="/message-requests"]',
    'a[href="/channels/@me"]',
];

const SPEAKER_PATH =
    "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z";

// Иконки статуса (Material Icons, Apache 2.0)
const MIC_OFF_PATH =
    "M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z";
const HEADSET_PATH =
    "M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z";
const VIDEO_PATH =
    "M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z";

const CSS = `
#${PANEL_ID}{list-style:none;margin:8px 0 4px;padding:0 8px}
#${PANEL_ID} .vcp-header{display:flex;align-items:center;gap:4px;padding:4px 8px;cursor:pointer;user-select:none;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.02em;color:var(--channels-default,#949ba4)}
#${PANEL_ID} .vcp-header:hover{color:var(--interactive-hover,#dbdee1)}
#${PANEL_ID} .vcp-arrow{font-size:10px;transition:transform .15s}
#${PANEL_ID}.vcp-collapsed .vcp-arrow{transform:rotate(-90deg)}
#${PANEL_ID} .vcp-channel{display:flex;align-items:center;gap:8px;padding:4px 8px;margin:1px 0;border-radius:4px;cursor:pointer;color:var(--channels-default,#949ba4)}
#${PANEL_ID} .vcp-channel:hover{background:var(--background-modifier-hover,rgba(79,84,92,.16));color:var(--interactive-hover,#dbdee1)}
#${PANEL_ID} .vcp-icon{flex:none;width:20px;height:20px}
#${PANEL_ID} .vcp-texts{flex:1;min-width:0}
#${PANEL_ID} .vcp-name{font-size:15px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${PANEL_ID} .vcp-guild{font-size:11px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${PANEL_ID} .vcp-unpin{display:none;flex:none;border:none;background:transparent;color:inherit;cursor:pointer;font-size:14px;padding:0 2px}
#${PANEL_ID} .vcp-channel:hover .vcp-unpin{display:block}
#${PANEL_ID} .vcp-user{display:flex;align-items:center;gap:8px;padding:2px 8px 2px 36px;color:var(--channels-default,#949ba4);font-size:14px}
#${PANEL_ID} .vcp-user img{width:20px;height:20px;border-radius:50%;flex:none}
#${PANEL_ID} .vcp-user span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${PANEL_ID} .vcp-hint{padding:4px 8px;font-size:12px;color:var(--text-muted,#80848e)}
#${PANEL_ID} .vcp-user .vcp-uname{flex:1;min-width:0}
#${PANEL_ID} .vcp-status{display:flex;align-items:center;gap:4px;flex:none;margin-left:auto}
#${PANEL_ID} .vcp-status-icon{width:16px;height:16px;flex:none;color:var(--channels-default,#949ba4)}
#${PANEL_ID} .vcp-status-icon.vcp-danger{color:var(--status-danger,#f23f43)}
#${PANEL_ID} .vcp-user .vcp-live{flex:none;padding:0 4px;border-radius:3px;background:var(--status-danger,#f23f43);color:#fff;font-size:10px;font-weight:700;line-height:14px;letter-spacing:.02em;text-transform:uppercase;overflow:visible}
#${PANEL_ID} .vcp-count{flex:none;font-size:12px;font-weight:600;color:var(--text-muted,#80848e)}
#${PANEL_ID} .vcp-channel:hover .vcp-count{display:none}
#${PANEL_ID} .vcp-channel.vcp-current{background:var(--background-modifier-selected,rgba(79,84,92,.24));color:var(--status-positive,#23a55a)}
#${PANEL_ID} .vcp-channel.vcp-current .vcp-name{color:var(--status-positive,#23a55a)}
#${PANEL_ID}.vcp-compact .vcp-channel{padding-top:2px;padding-bottom:2px}
#${PANEL_ID}.vcp-compact .vcp-name{font-size:14px}
#${PANEL_ID}.vcp-compact .vcp-user{padding-top:1px;padding-bottom:1px;padding-left:32px;font-size:13px}
#${PANEL_ID}.vcp-compact .vcp-user img{width:16px;height:16px}
`;

let panel: HTMLElement | null = null;
let timer: any = null;
let raf = 0;
let lastSig = "";
let prevMembers: Record<string, Set<string>> | null = null;

// ───────── Закрепление ─────────

const getPinned = (): string[] => settings.store.pinned ?? [];
const isPinned = (id: string) => getPinned().includes(id);

function togglePin(id: string) {
    const pinned = getPinned();
    if (pinned.includes(id)) {
        settings.store.pinned = pinned.filter(x => x !== id);
        showToast("Войс откреплён", ToastType.MESSAGE);
    } else {
        settings.store.pinned = [...pinned, id];
        showToast("Войс закреплён", ToastType.SUCCESS);
    }
    lastSig = "";
    prevMembers = null; // чтобы новый закреп не вызвал ложные «зашёл в войс»
    renderPanel();
}

function joinChannel(id: string) {
    const channel = ChannelStore.getChannel(id);
    if (!channel) return showToast("Канал не найден (возможно, ты вышел с сервера)", ToastType.FAILURE);

    const mode = settings.store.joinMode || "join";
    try {
        if (mode !== "open") VoiceActions.selectVoiceChannel(channel.id);
        if (mode !== "join") NavigationRouter.transitionTo(`/channels/${channel.guild_id}/${channel.id}`);
    } catch (e) {
        console.error("[PinnedVoice]", e);
        showToast("Не удалось зайти в канал", ToastType.FAILURE);
    }
}

// ───────── Данные для панели ─────────

function getVoiceStates(channelId: string): Record<string, any> {
    try {
        const raw = VoiceStateStore.getVoiceStatesForChannel(channelId);
        if (!raw) return {};
        if (Array.isArray(raw)) {
            return Object.fromEntries(raw.map(v => [v?.user?.id ?? v?.userId, v?.voiceState ?? v]).filter(([id]) => id));
        }
        return raw;
    } catch {
        return {};
    }
}

function displayName(guildId: string, uid: string) {
    const user = UserStore.getUser(uid);
    return GuildMemberStore.getNick?.(guildId, uid) ?? user?.globalName ?? user?.username ?? "…";
}

function buildState() {
    const s = settings.store;
    const items = [];
    const currentVc = SelectedChannelStore.getVoiceChannelId?.() ?? null;

    for (const id of getPinned()) {
        const channel = ChannelStore.getChannel(id);
        if (!channel) continue;

        const states = getVoiceStates(id);
        const userIds = Object.keys(states);
        if (s.hideEmpty && !userIds.length) continue;

        const max = Math.max(1, Math.floor(Number(s.maxUsers) || 8));
        let users = [];
        if (s.showUsers) {
            users = userIds.map(uid => {
                const user = UserStore.getUser(uid);
                const st = states[uid] ?? {};
                let avatar = "";
                try {
                    avatar = user?.getAvatarURL?.(channel.guild_id, 32, false) ?? "";
                } catch { }
                return {
                    id: uid,
                    name: displayName(channel.guild_id, uid),
                    avatar,
                    // Различаем «сам выключил» и «выключил сервер» — как в Discord
                    deaf: !!(st.deaf || st.selfDeaf),
                    deafByServer: !!st.deaf,
                    muted: !!(st.mute || st.selfMute),
                    mutedByServer: !!st.mute,
                    stream: !!s.showStreamBadge && !!st.selfStream,
                    video: !!s.showVideoIcon && !!st.selfVideo,
                };
            });

            if (s.sortUsers === "alpha") {
                users.sort((a, b) => a.name.localeCompare(b.name));
            } else if (s.sortUsers === "unmuted") {
                const rank = u => (u.deaf ? 2 : u.muted ? 1 : 0);
                users.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
            }
            users = users.slice(0, max);
        }

        items.push({
            id,
            name: channel.name,
            guild: s.showGuildName ? GuildStore.getGuild(channel.guild_id)?.name ?? "" : "",
            count: userIds.length,
            users,
            extra: s.showUsers ? Math.max(0, userIds.length - users.length) : 0,
            current: !!s.highlightCurrent && currentVc === id,
        });
    }

    if (s.sortChannels === "busiest") {
        items.sort((a, b) => b.count - a.count);
    } else if (s.sortChannels === "alpha") {
        items.sort((a, b) => a.name.localeCompare(b.name));
    }

    return {
        title: s.title || "Закреплённые войсы",
        collapsed: !!s.collapsed,
        compact: !!s.compact,
        showCount: !!s.showCount,
        statusIcons: !!s.showStatusIcons,
        hint: getPinned().length === 0,
        items,
    };
}

// Уведомление, когда кто-то заходит в закреплённый войс
function checkJoins() {
    if (!settings.store.notifyJoin) {
        prevMembers = null;
        return;
    }
    const me = UserStore.getCurrentUser?.()?.id;
    const next: Record<string, Set<string>> = {};
    for (const id of getPinned()) {
        if (!ChannelStore.getChannel(id)) continue;
        next[id] = new Set(Object.keys(getVoiceStates(id)));
    }

    if (prevMembers) {
        let shown = 0;
        for (const id of Object.keys(next)) {
            const before = prevMembers[id];
            if (!before) continue; // канал только что закрепили
            const channel = ChannelStore.getChannel(id);
            for (const uid of next[id]) {
                if (before.has(uid) || uid === me || shown >= 3) continue;
                shown++;
                showToast(`${displayName(channel.guild_id, uid)} зашёл в «${channel.name}»`, ToastType.MESSAGE);
            }
        }
    }
    prevMembers = next;
}

function onVoiceChange() {
    checkJoins();
    scheduleRender();
}

// ───────── Отрисовка ─────────

function el(tag: string, className?: string, text?: string) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function makeSvg(className: string, d: string, slash = false, title?: string) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", d);
    svg.appendChild(path);
    if (slash) {
        const line = document.createElementNS(SVG_NS, "line");
        line.setAttribute("x1", "3.5");
        line.setAttribute("y1", "3.5");
        line.setAttribute("x2", "20.5");
        line.setAttribute("y2", "20.5");
        line.setAttribute("stroke", "currentColor");
        line.setAttribute("stroke-width", "2.4");
        line.setAttribute("stroke-linecap", "round");
        svg.appendChild(line);
    }
    if (title) {
        const t = document.createElementNS(SVG_NS, "title");
        t.textContent = title;
        svg.appendChild(t);
    }
    return svg;
}

const speakerIcon = () => makeSvg("vcp-icon", SPEAKER_PATH);

// Блок статуса справа от ника: наушники / микрофон / камера / бейдж «В ЭФИРЕ»
function statusBlock(u: any): HTMLElement | null {
    const box = el("div", "vcp-status");

    if (u.stream) {
        const live = el("span", "vcp-live", "В эфире");
        live.title = "Стримит";
        box.appendChild(live);
    }
    if (u.video) {
        box.appendChild(makeSvg("vcp-status-icon", VIDEO_PATH, false, "Камера включена"));
    }
    // Как в Discord: если выключены наушники — микрофон отдельно не показываем
    if (u.deaf) {
        const svg = makeSvg(
            "vcp-status-icon" + (u.deafByServer ? " vcp-danger" : ""),
            HEADSET_PATH,
            true,
            u.deafByServer ? "Звук отключён сервером" : "Наушники выключены"
        );
        box.appendChild(svg);
    } else if (u.muted) {
        box.appendChild(makeSvg(
            "vcp-status-icon" + (u.mutedByServer ? " vcp-danger" : ""),
            MIC_OFF_PATH,
            false,
            u.mutedByServer ? "Микрофон выключен сервером" : "Микрофон выключен"
        ));
    }

    return box.childElementCount ? box : null;
}

function renderPanel() {
    if (!panel) return;
    const state = buildState();
    const sig = JSON.stringify(state);
    if (sig === lastSig) return;
    lastSig = sig;

    if (state.hint && !settings.store.showWhenEmpty) {
        panel.style.display = "none";
        return;
    }
    panel.style.display = "";
    panel.classList.toggle("vcp-collapsed", state.collapsed);
    panel.classList.toggle("vcp-compact", state.compact);

    const nodes: HTMLElement[] = [];

    const header = el("div", "vcp-header");
    header.appendChild(el("span", "vcp-arrow", "▼"));
    header.appendChild(el("span", "", state.title));
    nodes.push(header);

    if (!state.collapsed) {
        if (state.hint) {
            nodes.push(el("div", "vcp-hint", "Нажми ПКМ на голосовом канале на сервере → «Закрепить войс»"));
        }

        for (const item of state.items) {
            const row = el("div", "vcp-channel" + (item.current ? " vcp-current" : ""));
            row.dataset.channel = item.id;
            row.appendChild(speakerIcon());

            const texts = el("div", "vcp-texts");
            texts.appendChild(el("div", "vcp-name", item.name));
            if (item.guild) texts.appendChild(el("div", "vcp-guild", item.guild));
            row.appendChild(texts);

            if (state.showCount && item.count > 0) {
                row.appendChild(el("span", "vcp-count", String(item.count)));
            }

            const unpin = el("button", "vcp-unpin", "✕");
            unpin.title = "Открепить";
            unpin.dataset.unpin = item.id;
            row.appendChild(unpin);
            nodes.push(row);

            for (const u of item.users) {
                const line = el("div", "vcp-user");
                if (u.avatar) {
                    const img = el("img") as HTMLImageElement;
                    img.src = u.avatar;
                    img.alt = "";
                    line.appendChild(img);
                }
                line.appendChild(el("span", "vcp-uname", u.name));
                if (state.statusIcons || u.stream || u.video) {
                    const status = statusBlock(state.statusIcons ? u : { ...u, deaf: false, muted: false });
                    if (status) line.appendChild(status);
                }
                nodes.push(line);
            }
            if (item.extra > 0) {
                nodes.push(el("div", "vcp-user", `+${item.extra} ещё`));
            }
        }
    }

    panel.replaceChildren(...nodes);
}

function onPanelClick(e: MouseEvent) {
    const target = e.target as HTMLElement;

    const unpin = target.closest("[data-unpin]") as HTMLElement | null;
    if (unpin) {
        e.stopPropagation();
        return togglePin(unpin.dataset.unpin!);
    }
    if (target.closest(".vcp-header")) {
        settings.store.collapsed = !settings.store.collapsed;
        lastSig = "";
        return renderPanel();
    }
    const row = target.closest("[data-channel]") as HTMLElement | null;
    if (row) joinChannel(row.dataset.channel!);
}

function findAnchor(): HTMLElement | null {
    for (const selector of ANCHORS) {
        const link = document.querySelector(selector);
        if (link) return (link.closest("li") ?? link.parentElement) as HTMLElement;
    }
    return null;
}

function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
}

// Следим, чтобы панель была на месте: Discord перерисовывает боковую панель
let anchorEl: HTMLElement | null = null; // запоминаем «якорь», чтобы не искать его по DOM каждый раз

function sync() {
    if (document.hidden) return; // окно свёрнуто — не тратим ресурсы

    // быстрый путь: панель стоит на своём месте — не ищем якорь заново (это несколько querySelector)
    if (panel?.isConnected && anchorEl?.isConnected) {
        let ref: HTMLElement = anchorEl;
        while (ref.nextElementSibling?.hasAttribute("data-pluginsbtn")) ref = ref.nextElementSibling as HTMLElement;
        if (ref.nextElementSibling === panel) {
            renderPanel(); // дешёвая проверка подписи: перерисует только если что-то изменилось
            return;
        }
    }

    const anchor = findAnchor();
    anchorEl = anchor;
    if (!anchor) {
        panel?.remove();
        return;
    }

    injectStyle();
    if (!panel) {
        panel = document.createElement(anchor.tagName.toLowerCase());
        panel.id = PANEL_ID;
        panel.addEventListener("click", onPanelClick);
        lastSig = "";
    }

    // Если рядом есть кнопка «Плагины» (PluginsButton), встаём после неё, чтобы не толкаться
    let ref = anchor;
    while (ref.nextElementSibling?.hasAttribute("data-pluginsbtn")) ref = ref.nextElementSibling as HTMLElement;
    if (ref.nextElementSibling !== panel) ref.after(panel);

    renderPanel();
}

function scheduleRender() {
    if (raf) return;
    raf = requestAnimationFrame(() => {
        raf = 0;
        renderPanel();
    });
}

export default definePlugin({
    name: "PinnedVoice",
    description: "Раздел «Закреплённые войсы» в боковой панели личных сообщений: закрепляй голосовые каналы через ПКМ и смотри, кто в них сидит — с иконками мута/наушников/стрима/камеры как в Discord",
    authors: [{ name: "you", id: 0n }],
    settings,

    contextMenus: {
        "channel-context"(children, { channel }) {
            if (!channel || !(channel.isVocal?.() ?? [2, 13].includes(channel.type))) return;

            const pinned = isPinned(channel.id);
            children.push(
                <Menu.MenuSeparator />,
                <Menu.MenuItem
                    id="vc-pinned-voice"
                    label={pinned ? "Открепить войс" : "Закрепить войс"}
                    action={() => togglePin(channel.id)}
                />
            );
        },
    },

    start() {
        timer = setInterval(sync, 1500);
        try {
            VoiceStateStore.addChangeListener(onVoiceChange);
        } catch (e) {
            console.warn("[PinnedVoice] не удалось подписаться на обновления войса, раздел обновляется по таймеру", e);
        }
        checkJoins(); // запоминаем, кто уже сидит, чтобы не уведомлять о старых
        sync();
    },

    stop() {
        clearInterval(timer);
        try {
            VoiceStateStore.removeChangeListener(onVoiceChange);
        } catch { }
        cancelAnimationFrame(raf);
        raf = 0;
        prevMembers = null;
        anchorEl = null;
        panel?.remove();
        panel = null;
        document.getElementById(STYLE_ID)?.remove();
    },
});