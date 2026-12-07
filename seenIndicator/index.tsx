// @ts-nocheck
import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { findStoreLazy } from "@webpack";
import { ChannelStore, FluxDispatcher, MessageStore, UserStore } from "@webpack/common";

/*
 * SeenIndicator — «просмотрено / не просмотрено» возле своих сообщений в личке, как в Telegram.
 *
 * ВАЖНО: Discord не передаёт клиенту информацию о том, что собеседник прочитал сообщение
 * (у собеседника есть своё read-state, но другим оно не отправляется). Поэтому «просмотрено»
 * определяется по косвенным признакам, которые точно значат, что человек открыл чат:
 *   1) он написал новое сообщение после твоего;
 *   2) он начал печатать в этом диалоге;
 *   3) он поставил реакцию на сообщение (считается просмотренным всё до этого сообщения).
 * Если собеседник просто открыл чат и молча вышел — увидеть это невозможно.
 */

const PresenceStore = findStoreLazy("PresenceStore");

const STORE_KEY = "SeenIndicator_v1";
const STYLE_ID = "vc-seen-indicator-style";
const MARK_CLASS = "vc-seen-mark";
const MAX_CHANNELS = 1000;

const settings = definePluginSettings({
    style: {
        type: OptionType.SELECT,
        description: "Как показывать статус",
        options: [
            { label: "Галочки (как в Telegram)", value: "checks", default: true },
            { label: "Галочки и текст", value: "both" },
            { label: "Только текст", value: "text" },
        ],
        onChange: () => scheduleScan(),
    },
    showSent: {
        type: OptionType.BOOLEAN,
        description: "Показывать серую галочку «отправлено», пока сообщение не просмотрено",
        default: true,
        onChange: () => scheduleScan(),
    },
    markOnTyping: {
        type: OptionType.BOOLEAN,
        description: "Считать сообщения просмотренными, когда собеседник начал печатать",
        default: true,
    },
    markOnReaction: {
        type: OptionType.BOOLEAN,
        description: "Считать сообщения просмотренными, когда собеседник поставил реакцию",
        default: true,
    },
    guessOnline: {
        type: OptionType.BOOLEAN,
        description: "Показывать «возможно просмотрено» (серая ✓✓), если собеседник сейчас в сети, а подтверждения нет. Это только догадка, Discord такое не сообщает",
        default: true,
        onChange: () => scheduleScan(),
    },
    guessDelay: {
        type: OptionType.NUMBER,
        description: "Через сколько секунд после отправки показывать «возможно просмотрено»",
        default: 20,
        onChange: () => scheduleScan(),
    },
    markBots: {
        type: OptionType.BOOLEAN,
        description: "Показывать статус и в диалогах с ботами (боты ничего не «читают», так что почти всегда будет «отправлено»)",
        default: false,
        onChange: () => scheduleScan(),
    },
    seenColor: {
        type: OptionType.STRING,
        description: "Цвет галочек «просмотрено» (например #4fa8ff)",
        default: "#4fa8ff",
        onChange: () => scheduleScan(),
    },
});

let active = false;
let seenMap: Record<string, string> = {}; // channelId -> id последнего сообщения, которое точно просмотрено
let saveTimer: any = 0;
let rafId = 0;
let tickTimer: any = 0;
let observer: MutationObserver | null = null;
let unsubscribers: Array<() => void> = [];

const big = (id: any): bigint => {
    try { return BigInt(id); } catch { return 0n; }
};

function me(): string | undefined {
    return UserStore.getCurrentUser?.()?.id;
}

/** Личка 1 на 1 → возвращает собеседника, иначе null. */
function getDmUser(channelId: string) {
    const ch = ChannelStore.getChannel(channelId);
    if (!ch || ch.type !== 1) return null;
    const uid = ch.recipients?.[0];
    return UserStore.getUser?.(uid) ?? { id: uid };
}

function messagesOf(channelId: string): any[] {
    const col = MessageStore.getMessages?.(channelId);
    return col?._array ?? col?.toArray?.() ?? [];
}

/** id самого свежего своего сообщения, которое уже отправлено. */
function latestOwnId(channelId: string): string | null {
    const mine = me();
    const arr = messagesOf(channelId);
    for (let i = arr.length - 1; i >= 0; i--) {
        const m = arr[i];
        if (m?.author?.id === mine && m.state !== "SENDING" && m.state !== "SEND_FAILED") return m.id;
    }
    return null;
}

/** Всё, что не новее этого id, собеседник уже видел. */
function seenUpTo(channelId: string, cache: Map<string, string>): string {
    const hit = cache.get(channelId);
    if (hit !== undefined) return hit;

    let best = seenMap[channelId] ?? "0";
    const mine = me();
    const arr = messagesOf(channelId);
    for (let i = arr.length - 1; i >= 0; i--) {
        const m = arr[i];
        if (m?.author && m.author.id !== mine) {
            // собеседник что-то написал → видел всё, что было до этого
            if (big(m.id) > big(best)) best = m.id;
            break;
        }
    }
    cache.set(channelId, best);
    return best;
}

function markSeen(channelId: string, upTo: string | null) {
    if (!upTo) return;
    const cur = seenMap[channelId];
    if (cur && big(cur) >= big(upTo)) return;
    seenMap[channelId] = upTo;
    scheduleSave();
    scheduleScan();
}

function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 1500);
}

function saveNow() {
    clearTimeout(saveTimer);
    try {
        const keys = Object.keys(seenMap);
        if (keys.length > MAX_CHANNELS) {
            for (const k of keys.slice(0, keys.length - MAX_CHANNELS)) delete seenMap[k];
        }
        DataStore.set(STORE_KEY, seenMap);
    } catch (e) {
        console.warn("[SeenIndicator] не удалось сохранить", e);
    }
}

const ICON_SENT = '<svg width="15" height="12" viewBox="0 0 15 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6.4l3.2 3.2L12.4 2.6"/></svg>';
const ICON_SEEN = '<svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6.4l3.2 3.2L11 2.6"/><path d="M7.2 8.6l1 1L15.2 2.6"/></svg>';

type MarkState = "sent" | "maybe" | "seen";

function render(el: HTMLElement, state: MarkState) {
    const style = settings.store.style;
    const text = state === "seen" ? "Просмотрено" : state === "maybe" ? "Возможно просмотрено" : "Отправлено";
    const icon = state === "sent" ? ICON_SENT : ICON_SEEN;
    el.innerHTML =
        (style !== "text" ? icon : "") +
        (style !== "checks" ? `<span>${text}</span>` : "");
    el.title = state === "seen"
        ? "Собеседник просмотрел сообщение (он ответил, печатал или поставил реакцию)"
        : state === "maybe"
            ? "Возможно просмотрено: собеседник в сети, но подтверждения нет (это догадка)"
            : "Отправлено, но пока нет признаков, что собеседник его просмотрел";
}

function removeMark(li: Element) {
    li.querySelector(`.${MARK_CLASS}`)?.remove();
}

function applyMark(li: Element, state: MarkState) {
    const host = li.querySelector('[id^="message-content-"]');
    const target = host ?? li;
    const key = `${state}|${settings.store.style}`;

    let el = li.querySelector(`.${MARK_CLASS}`) as HTMLElement | null;
    if (el && el.parentElement === target && el.dataset.key === key) return; // ничего не поменялось — DOM не трогаем

    if (!el) {
        el = document.createElement("span");
        el.className = MARK_CLASS;
    }
    el.dataset.state = state;
    el.dataset.key = key;
    el.classList.toggle("vc-seen-abs", !host);
    render(el, state);
    if (el.parentElement !== target) target.appendChild(el);
}

function scan() {
    rafId = 0;
    if (!active) return;

    document.documentElement.style.setProperty("--vc-seen-color", settings.store.seenColor || "#4fa8ff");

    const mine = me();
    if (!mine) return;

    const cache = new Map<string, string>();
    document.querySelectorAll('li[id^="chat-messages-"]').forEach(li => {
        const m = /^chat-messages-(\d+)-(\d+)$/.exec(li.id);
        if (!m) return removeMark(li);
        const [, channelId, messageId] = m;

        const dmUser: any = getDmUser(channelId);
        if (!dmUser || (dmUser.bot && !settings.store.markBots)) return removeMark(li);

        const msg = MessageStore.getMessage?.(channelId, messageId);
        if (!msg || msg.author?.id !== mine) return removeMark(li);
        if (msg.state === "SENDING" || msg.state === "SEND_FAILED") return removeMark(li);
        if (msg.type !== 0 && msg.type !== 19 && msg.type !== 20) return removeMark(li); // системные сообщения пропускаем

        const seen = big(messageId) <= big(seenUpTo(channelId, cache));
        let state: MarkState = seen ? "seen" : "sent";

        if (!seen && settings.store.guessOnline) {
            // догадка: собеседник сейчас в сети, и с момента отправки прошло достаточно времени
            const status = PresenceStore?.getStatus?.(dmUser.id);
            const age = Date.now() - Number(new Date(msg.timestamp));
            const delay = Math.max(0, Number(settings.store.guessDelay) || 0) * 1000;
            if (status === "online" && age >= delay) state = "maybe";
        }

        if (state === "sent" && !settings.store.showSent) return removeMark(li);
        applyMark(li, state);
    });
}

function scheduleScan() {
    if (!active || rafId) return;
    rafId = requestAnimationFrame(scan);
}

// ---------- события Discord ----------

function onMessageCreate(e: any) {
    const { channelId, message } = e ?? {};
    if (!message || e.optimistic) return;
    if (message.author?.id && message.author.id !== me() && getDmUser(channelId)) {
        markSeen(channelId, message.id); // собеседник написал → видел всё до этого
    } else {
        scheduleScan();
    }
}

function onTyping(e: any) {
    if (!settings.store.markOnTyping) return;
    const { channelId, userId } = e ?? {};
    if (!userId || userId === me() || !getDmUser(channelId)) return;
    markSeen(channelId, latestOwnId(channelId));
}

function onReaction(e: any) {
    if (!settings.store.markOnReaction) return;
    const { channelId, messageId, userId } = e ?? {};
    if (!userId || userId === me() || !getDmUser(channelId)) return;
    markSeen(channelId, messageId);
}

const FLUX_EVENTS: Array<[string, (e: any) => void]> = [
    ["MESSAGE_CREATE", onMessageCreate],
    ["TYPING_START", onTyping],
    ["MESSAGE_REACTION_ADD", onReaction],
    ["MESSAGE_UPDATE", scheduleScan],
    ["MESSAGE_DELETE", scheduleScan],
    ["LOAD_MESSAGES_SUCCESS", scheduleScan],
    ["CHANNEL_SELECT", scheduleScan],
    ["PRESENCE_UPDATES", scheduleScan],
];

const CSS = `
.${MARK_CLASS} {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-left: 6px;
    vertical-align: -2px;
    font-size: 11px;
    line-height: 1;
    white-space: nowrap;
    user-select: none;
    color: var(--text-muted, #80848e);
    opacity: .9;
    transition: color .2s ease;
}
.${MARK_CLASS}[data-state="seen"] { color: var(--vc-seen-color, #4fa8ff); opacity: 1; }
.${MARK_CLASS}[data-state="maybe"] { opacity: .75; }
.${MARK_CLASS} svg { display: block; }
.${MARK_CLASS}.vc-seen-abs { position: absolute; right: 16px; bottom: 2px; margin: 0; }
`;

export default definePlugin({
    name: "SeenIndicator",
    description: "Показывает возле твоих сообщений в личке, просмотрел ли их собеседник (✓ отправлено / ✓✓ просмотрено), как в Telegram. Определяется по ответу, набору текста и реакциям собеседника",
    authors: [{ name: "you", id: 0n }],
    settings,

    async start() {
        active = true;

        try {
            seenMap = (await DataStore.get(STORE_KEY)) ?? {};
        } catch {
            seenMap = {};
        }
        if (!active) return; // плагин успели выключить, пока грузились данные

        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);

        for (const [type, fn] of FLUX_EVENTS) {
            FluxDispatcher.subscribe(type, fn);
            unsubscribers.push(() => FluxDispatcher.unsubscribe(type, fn));
        }

        observer = new MutationObserver(scheduleScan);
        observer.observe(document.body, { childList: true, subtree: true });

        tickTimer = setInterval(scheduleScan, 5000); // чтобы «возможно просмотрено» появлялось по истечении задержки
        scheduleScan();
    },

    stop() {
        active = false;
        clearInterval(tickTimer);
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        observer?.disconnect();
        observer = null;
        unsubscribers.forEach(fn => { try { fn(); } catch { } });
        unsubscribers = [];
        saveNow();
        document.getElementById(STYLE_ID)?.remove();
        document.querySelectorAll(`.${MARK_CLASS}`).forEach(el => el.remove());
        document.documentElement.style.removeProperty("--vc-seen-color");
    },
});