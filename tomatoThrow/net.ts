// Обмен бросками между теми, у кого стоит плагин и открыт тот же канал.
// Минимальный MQTT поверх WebSocket через бесплатный публичный брокер.
import { showToast } from "@webpack/common";

const BROKER = "wss://broker.emqx.io:8084/mqtt";

export type Msg = { k: "t"; s: string; x: number; y: number; } | { k: "s"; };

const SELF = Math.random().toString(36).slice(2, 10);
const enc = new TextEncoder();
const dec = new TextDecoder();

let ws: WebSocket | null = null;
let ready = false;
let running = false;
let topic = "";
let roomSeq = 0;
let ping = 0;
let retry = 0;
let buf: number[] = [];
let handler: (from: string, msg: Msg) => void = () => { };

const str = (s: string) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

function packet(head: number, body: number[]) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    const len: number[] = [];
    let n = body.length;
    do { len.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
    ws.send(new Uint8Array([head, ...len, ...body]));
}

const subscribe = () => { if (ready && topic) packet(0x82, [0, 1, ...str(topic), 0]); };

function read() {
    for (; ;) {
        let len = 0, mul = 1, i = 1;
        for (; ; i++) {
            if (i >= buf.length || i > 4) return;
            len += (buf[i] & 127) * mul;
            mul *= 128;
            if (!(buf[i] & 128)) break;
        }
        const start = i + 1;
        if (buf.length < start + len) return;
        const type = buf[0] >> 4;
        const body = buf.slice(start, start + len);
        buf = buf.slice(start + len);

        if (type === 2) { ready = body[1] === 0; subscribe(); }
        if (type !== 3 || len > 600) continue;
        const tl = (body[0] << 8) | body[1];
        if (dec.decode(new Uint8Array(body.slice(2, 2 + tl))) !== topic) continue;
        try {
            const m = JSON.parse(dec.decode(new Uint8Array(body.slice(2 + tl))));
            if (typeof m?.u === "string" && m.u !== SELF) handler(m.u.slice(0, 16), m);
        } catch { /* мусор из сети пропускаем */ }
    }
}

function connect() {
    if (!running) return;
    const sock = ws = new WebSocket(BROKER, "mqtt");
    sock.binaryType = "arraybuffer";
    buf = [];
    sock.onopen = () => {
        packet(0x10, [...str("MQTT"), 4, 2, 0, 60, ...str("tmt-" + SELF)]);
        ping = window.setInterval(() => packet(0xc0, []), 30000);
    };
    sock.onmessage = e => {
        if (ws !== sock) return;
        for (const b of new Uint8Array(e.data)) buf.push(b);
        read();
    };
    sock.onclose = () => {
        if (ws !== sock) return;
        ready = false;
        clearInterval(ping);
        if (running) retry = window.setTimeout(connect, 5000);
    };
}

/** Discord по умолчанию блокирует чужие адреса — один раз просим разрешение. */
async function allowed() {
    if (IS_WEB || await VencordNative.csp.isDomainAllowed(BROKER, ["connect-src"])) return true;
    const res = await VencordNative.csp.requestAddOverride(BROKER, ["connect-src"], "TomatoThrow");
    if (res === "ok") showToast({ text: "TomatoThrow: полностью перезапусти Discord, чтобы заработали чужие помидоры" });
    return false;
}

export async function startNet(onMsg: typeof handler) {
    handler = onMsg;
    if (running) return;
    running = true;
    if (await allowed() && running && !ws) connect();
}

export function stopNet() {
    running = false;
    ready = false;
    clearInterval(ping);
    clearTimeout(retry);
    ws?.close();
    ws = null;
}

export async function setRoom(channelId: string | null | undefined) {
    const seq = ++roomSeq;
    if (ready && topic) packet(0xa2, [0, 2, ...str(topic)]);
    topic = "";
    if (!channelId) return;
    const hash = await crypto.subtle.digest("SHA-256", enc.encode("tomatothrow:" + channelId));
    if (seq !== roomSeq) return;
    topic = "tmt1/" + Array.from(new Uint8Array(hash).slice(0, 16), b => b.toString(16).padStart(2, "0")).join("");
    subscribe();
}

export function send(msg: Msg) {
    if (ready && topic) packet(0x30, [...str(topic), ...enc.encode(JSON.stringify({ ...msg, u: SELF }))]);
}
