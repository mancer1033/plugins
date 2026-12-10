/*
 * TomatoThrow — плагин для Equicord
 * Кнопка справа снизу -> прицел -> клик бросает предмет в экран.
 * Пятна остаются. «Прекратить» -> веник проходит экран насквозь и всё сметает.
 *
 * Скины (настройки плагина -> «Чем кидаться»): помидор (по умолчанию), говно, банан,
 * арбуз, яйцо, пирог со сливками, апельсин, виноград и «микс». У каждого свой цвет
 * пятна, свой летящий предмет и свой звук попадания.
 *
 * Производительность: все пятна рисуются на одном <canvas> один раз (запекаются),
 * поэтому хоть 1000 бросков — нагрузки на экран нет. Анимация крутится
 * только пока что-то летит/стекает.
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { SelectedChannelStore } from "@webpack/common";

import { Msg, send, setRoom, startNet, stopNet } from "./net";

// Настоящий звук помидора (tomato-squash.mp3, обрезан и вшит прямо в плагин).
const SPLAT_MP3_B64 = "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MWOZzRYWGiqXBKXNWvrRJx2tfV5TkA2mLrVmFig+OVbg6GZmVVKtouu9XAFEykxBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//uCxLMAkgWa8seZKcJFM1xY9iJ4qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqoAIrL0HEVZoIWsLTKrmFreTjClDBQQJyazJpYZHy0j/7KuG5JlEVTUnCcJ5srzYyuE9isqo25ErdXCbmiERDRGSHzKIhIhk6gNstIVlTiS8Nz/+tjJWp5vjS7DyUVCEZIEaBtzUa+xq63P/Vw2MlU4DktrJSokGppEoq1VQYlDVVJV1UxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uAxJUD0EVIwMeNK4gAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=";

/* ---------------------------- скины ---------------------------- */

type Seeds = { fill: string; stroke: string; n: [number, number]; rx: number; ry: number; };

// Все предметы играют один и тот же настоящий звук помидора, но каждый — со своей обработкой.
type Snd = {
    rate: number; // скорость/высота: <1 ниже и тяжелее, >1 выше и легче
    lp?: number; // срез верхов (Гц) — глуше, «мягче»
    hp?: number; // срез низов (Гц) — тоньше, «суше»
    gain?: number; // громкость относительно помидора
    extra?: number; // сколько ещё раз «подпрыгнуть» звуку (россыпь)
};

type Skin = {
    id: string;
    label: string;
    emoji: string;
    colors: string[]; // цвета пятна и брызг
    drip: string; // цвет потёков
    gloss: string; // блик на пятне
    seeds?: Seeds; // зёрнышки / косточки / кусочки скорлупы
    sampleB64?: string; // свой звук (mp3 в base64); если нет — берётся звук помидора
    whoosh: number; // высота «вжух» при полёте
    snd: Snd; // как обработать звук помидора для этого предмета
};

// Чтобы поставить свой звук любому скину — добавь ему поле sampleB64 с mp3 в base64.
const SKINS: Skin[] = [
    {
        id: "tomato", label: "Помидор", emoji: "🍅",
        colors: ["#d92b1b", "#c81f12", "#e5392a", "#b9190e"],
        drip: "#c81f12", gloss: "rgba(255,138,118,.5)",
        seeds: { fill: "#f4d77f", stroke: "#e0b95a", n: [3, 6], rx: 4.2, ry: 2.5 },
        sampleB64: SPLAT_MP3_B64,
        whoosh: 1, snd: { rate: 1 }
    },
    {
        id: "poop", label: "Говно", emoji: "💩",
        colors: ["#6b4226", "#5a3720", "#7a4c2c", "#4d2e19"],
        drip: "#5a3720", gloss: "rgba(190,140,90,.45)",
        whoosh: 1, snd: { rate: 1 }
    },
    {
        id: "banana", label: "Банан", emoji: "🍌",
        colors: ["#f3e3a1", "#ecd983", "#f8edb8", "#e0cb6e"],
        drip: "#ecd983", gloss: "rgba(255,252,210,.55)",
        seeds: { fill: "#3b2a18", stroke: "#2a1d10", n: [4, 8], rx: 2.2, ry: 1.4 },
        whoosh: 0.9, snd: { rate: 0.88, lp: 4500 }
    },
    {
        id: "watermelon", label: "Арбуз", emoji: "🍉",
        colors: ["#f0506e", "#e23d5c", "#ff6b86", "#d12f4f"],
        drip: "#e23d5c", gloss: "rgba(255,175,195,.5)",
        seeds: { fill: "#1c1c1c", stroke: "#000", n: [4, 7], rx: 4, ry: 2.4 },
        whoosh: 0.6, snd: { rate: 0.72, lp: 5000, gain: 1.1 }
    },
    {
        id: "egg", label: "Яйцо", emoji: "🥚",
        colors: ["#fffdf0", "#fff6d0", "#ffffff", "#f6c21c", "#fffaf0"],
        drip: "#fbe28a", gloss: "rgba(255,255,255,.6)",
        seeds: { fill: "#f3e9d8", stroke: "#d9c9ad", n: [3, 6], rx: 4.5, ry: 2.2 },
        whoosh: 1.4, snd: { rate: 1.3, hp: 450 }
    },
    {
        id: "pie", label: "Пирог со сливками", emoji: "🥧",
        colors: ["#fff3dc", "#f6e7c8", "#fffaf0", "#efdcb4"],
        drip: "#f3e3c1", gloss: "rgba(255,255,255,.7)",
        whoosh: 1, snd: { rate: 1 }
    },
    {
        id: "orange", label: "Апельсин", emoji: "🍊",
        colors: ["#ff9a1f", "#f58a0b", "#ffae3d", "#e97a05"],
        drip: "#f58a0b", gloss: "rgba(255,215,130,.5)",
        seeds: { fill: "#fff1c9", stroke: "#ffd37a", n: [3, 6], rx: 4, ry: 2 },
        whoosh: 1.1, snd: { rate: 1.15, hp: 150 }
    },
    {
        id: "grapes", label: "Виноград", emoji: "🍇",
        colors: ["#7b3fa0", "#6a2f8f", "#8f52b3", "#58217a"],
        drip: "#6a2f8f", gloss: "rgba(205,155,235,.5)",
        seeds: { fill: "#c9d98a", stroke: "#a9bb62", n: [2, 4], rx: 3.6, ry: 2.2 },
        whoosh: 1.25, snd: { rate: 1.4, hp: 250, extra: 2 }
    }
];

const SKIN_BY_ID = new Map(SKINS.map(s => [s.id, s]));
const DEFAULT_SKIN = "tomato";

const settings = definePluginSettings({
    skin: {
        type: OptionType.SELECT,
        description: "Чем кидаться",
        options: [
            ...SKINS.map(s => ({ label: `${s.emoji} ${s.label}`, value: s.id, default: s.id === DEFAULT_SKIN })),
            { label: "🎲 Микс (случайный предмет)", value: "mix" }
        ],
        onChange: () => {
            updateButton();
            warmUp();
        }
    },
    sound: {
        type: OptionType.BOOLEAN,
        description: "Звуки (полёт и попадание)",
        default: true
    },
    volume: {
        type: OptionType.SLIDER,
        description: "Громкость звуков",
        markers: [0, 10, 25, 50, 75, 100],
        default: 50,
        stickToMarkers: false
    },
    seeOthers: {
        type: OptionType.BOOLEAN,
        description: "Видеть чужие помидоры (и их скины) в открытом канале",
        default: true,
        onChange: (on: boolean) => {
            if (!on) dropRemotes();
            syncNet();
        }
    },
    shareMine: {
        type: OptionType.BOOLEAN,
        description: "Показывать мои броски другим",
        default: true,
        onChange: (on: boolean) => {
            if (!on) shareSweep();
            syncNet();
        }
    }
});

/* ---------------------------- утилиты ---------------------------- */

const TAU = Math.PI * 2;
const POP_MS = 320;
const MAX_FLIES = 60;
const SPRITE_POOL = 12;
const MAX_REMOTE = 6; // сколько чужих слоёв одновременно
const IDLE_MS = 5 * 60_000; // чужие пятна без новостей сметаются сами

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1));
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

/* ---------------------------- состояние ---------------------------- */

type Sprite = { c: HTMLCanvasElement; size: number; };
type Sheet = {
    c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; splats: number; skin: Skin; sweeping: boolean;
    broom: HTMLDivElement | null; wobble: Animation | null; raf: number; idle: number;
};
type Fly = { sheet: Sheet; sx: number; sy: number; tx: number; ty: number; t0: number; dur: number; arc: number; spin: number; skin: Skin; };
type Pop = { sheet: Sheet; sp: Sprite; x: number; y: number; sc: number; rot: number; t0: number; };
type Drip = { sheet: Sheet; x: number; y: number; w: number; h: number; t0: number; delay: number; dur: number; len: number; lx: number; ph: number; col: string; };
type Bit = { x: number; y: number; dx: number; dy: number; size: number; col: string; t0: number; dur: number; };

let styleEl: HTMLStyleElement | null = null;
let layer: HTMLDivElement | null = null;
let me: Sheet | null = null; // мои пятна
const sheets = new Set<Sheet>(); // все слои, включая чужие
const remotes = new Map<string, Sheet>();
let shared = false; // есть ли у других на экране мои пятна
let fxCanvas: HTMLCanvasElement | null = null; // сюда рисуется всё движущееся
let fxCtx: CanvasRenderingContext2D | null = null;
let overlay: HTMLDivElement | null = null;
let button: HTMLButtonElement | null = null;

let cssW = 0, cssH = 0, dpr = 1;
let active = false;
let raf = 0;
let dirty: [number, number, number, number] | null = null;
const flySprites = new Map<string, HTMLCanvasElement>(); // эмодзи летящих предметов
let poolTimer = 0;

const flies: Fly[] = [];
const pops: Pop[] = [];
const drips: Drip[] = [];
const bits: Bit[] = [];
const pools = new Map<string, Sprite[]>(); // запечённые пятна по id скина

/* ---------------------------- звук ---------------------------- */

let audioCtx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let voices = 0;
const sampleBufs = new Map<string, AudioBuffer>(); // готовые сэмплы (mp3) по id скина

function decodeSamples(ctx: AudioContext) {
    for (const s of SKINS) {
        if (!s.sampleB64) continue;
        try {
            const bin = atob(s.sampleB64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            ctx.decodeAudioData(bytes.buffer).then(b => { sampleBufs.set(s.id, b); }).catch(() => { });
        } catch { /* останется синтез как запасной вариант */ }
    }
}

function getAudio(): AudioContext | null {
    if (!settings.store.sound) return null;
    const vol = clamp(settings.store.volume ?? 50, 0, 100) / 100;
    if (vol <= 0) return null;

    if (!audioCtx) {
        try {
            audioCtx = new AudioContext();
            decodeSamples(audioCtx);
            master = audioCtx.createGain();
            master.connect(audioCtx.destination);
            noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
            const d = noiseBuf.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        } catch {
            audioCtx = null;
            return null;
        }
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => { });
    if (master) master.gain.value = Math.pow(vol, 1.5);
    return audioCtx;
}

function playWhoosh(durMs: number, skin: Skin) {
    const ctx = getAudio();
    if (!ctx || !master || !noiseBuf) return;
    const t = ctx.currentTime;
    const dur = durMs / 1000;
    const pitch = rand(0.85, 1.2) * skin.whoosh;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(450 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(1700 * pitch, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(t, rand(0, 0.5));
    src.stop(t + dur + 0.02);
}

/* --- кирпичики для синтеза: шум через фильтр и тон с огибающей --- */

type NoiseOpts = { type: BiquadFilterType; f0: number; f1?: number; q?: number; at?: number; peak: number; atk?: number; dur: number; };
type ToneOpts = { type?: OscillatorType; f0: number; f1?: number; at?: number; peak: number; atk?: number; dur: number; };

function noise(ctx: AudioContext, t: number, o: NoiseOpts) {
    if (!master || !noiseBuf) return;
    const at = t + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, at);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, at + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(o.peak, at + (o.atk ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.001, at + o.dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(at, rand(0, 0.5));
    src.stop(at + o.dur + 0.02);
}

function tone(ctx: AudioContext, t: number, o: ToneOpts) {
    if (!master) return;
    const at = t + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(o.f0, at);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, at + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(o.peak, at + (o.atk ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.001, at + o.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(at);
    osc.stop(at + o.dur + 0.02);
}

/* --- звуки попадания: у каждого предмета свой (p — случайная высота тона) --- */

// помидор: мокрый шлёп + глухой удар + «хлюп» (запасной вариант, пока не декодировался настоящий сэмпл)
function synthTomato(ctx: AudioContext, t: number, p: number) {
    noise(ctx, t, { type: "lowpass", f0: 1400 * p, f1: 180 * p, q: 1.2, peak: 0.9, dur: 0.24 });
    tone(ctx, t, { f0: 170 * p, f1: 45, peak: 0.8, dur: 0.16 });
    noise(ctx, t, { type: "bandpass", f0: 500 * p, f1: 1300 * p, q: 4, at: 0.02, peak: 0.35, atk: 0.02, dur: 0.15 });
}

function playSplat(skin: Skin) {
    const ctx = getAudio();
    if (!ctx || !master) return;
    if (voices >= 14) return;
    voices++;

    const buf = sampleBufs.get(skin.id) ?? sampleBufs.get("tomato");
    if (!buf) {
        // сэмпл ещё декодируется (самый первый бросок)
        synthTomato(ctx, ctx.currentTime, rand(0.85, 1.15));
        window.setTimeout(() => { voices = Math.max(0, voices - 1); }, 900);
        return;
    }

    const v = skin.snd;
    const hits = 1 + (v.extra ?? 0);
    const t0 = ctx.currentTime;
    for (let i = 0; i < hits; i++) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = v.rate * rand(0.92, 1.08); // лёгкая вариация, чтобы не звучало одинаково
        let node: AudioNode = src;
        if (v.hp) {
            const f = ctx.createBiquadFilter();
            f.type = "highpass";
            f.frequency.value = v.hp;
            node.connect(f);
            node = f;
        }
        if (v.lp) {
            const f = ctx.createBiquadFilter();
            f.type = "lowpass";
            f.frequency.value = v.lp;
            node.connect(f);
            node = f;
        }
        const g = ctx.createGain();
        g.gain.value = rand(0.85, 1) * (v.gain ?? 1) * (i === 0 ? 1 : 0.55 / i);
        node.connect(g);
        g.connect(master);
        if (i === hits - 1) src.onended = () => { voices = Math.max(0, voices - 1); };
        src.start(t0 + i * rand(0.05, 0.09));
    }
}

/* ---------------------------- стили ---------------------------- */

const crosshairSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">` +
    `<g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"><circle cx="24" cy="24" r="13"/><path d="M24 3v12M24 33v12M3 24h12M33 24h12"/></g>` +
    `<g fill="none" stroke="#ff2d2d" stroke-width="2.5" stroke-linecap="round"><circle cx="24" cy="24" r="13"/><path d="M24 3v12M24 33v12M3 24h12M33 24h12"/></g>` +
    `<circle cx="24" cy="24" r="2.2" fill="#ff2d2d"/></svg>`;

const cursorCss = `url("data:image/svg+xml,${encodeURIComponent(crosshairSvg)}") 24 24, crosshair`;

const BROOM_W = 64;
const HANDLE_LEN = 760;
const HANDLE_ANGLE = 28;
// на сколько веник должен уехать за правый край, чтобы и ручка полностью ушла за экран
const BROOM_EXIT = Math.ceil(HANDLE_LEN * Math.cos((HANDLE_ANGLE * Math.PI) / 180)) + 80;

const css = `
.tmt-btn {
    position: fixed; right: 22px; bottom: 22px; z-index: 999999;
    height: 54px; min-width: 54px; padding: 0 14px; box-sizing: border-box;
    border-radius: 27px; border: 2px solid rgba(255,255,255,.18);
    background: radial-gradient(circle at 30% 30%, var(--tmt-hi, #ff6b57), var(--tmt-lo, #c6281a));
    color: #fff; font-size: 28px; line-height: 1; cursor: pointer;
    display: flex; align-items: center; justify-content: center; gap: 8px;
    box-shadow: 0 6px 18px rgba(0,0,0,.45);
    transition: transform .15s, box-shadow .15s, background .2s, opacity .2s;
    user-select: none; -webkit-user-select: none;
}
.tmt-btn:hover { transform: scale(1.08); }
.tmt-btn:active { transform: scale(.94); }
.tmt-btn .tmt-label { display: none; font: 600 14px/1 var(--font-primary, sans-serif); }
.tmt-btn.tmt-active { background: #2b2d31; border-color: #ed4245; animation: tmt-pulse 1.2s infinite; }
.tmt-btn.tmt-active .tmt-label { display: inline; }
.tmt-btn.tmt-busy { opacity: .5; pointer-events: none; }
@keyframes tmt-pulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(237,66,69,.55), 0 6px 18px rgba(0,0,0,.45); }
    50% { box-shadow: 0 0 0 10px rgba(237,66,69,0), 0 6px 18px rgba(0,0,0,.45); }
}

.tmt-overlay { position: fixed; inset: 0; z-index: 999995; display: none; cursor: ${cursorCss}; background: transparent; }

.tmt-layer { position: fixed; inset: 0; z-index: 999990; pointer-events: none; overflow: hidden; }
.tmt-layer canvas { position: absolute; left: 0; top: 0; pointer-events: none; }

.tmt-broom { position: fixed; left: 0; top: 0; width: ${BROOM_W}px; height: 100vh; z-index: 999996; pointer-events: none; will-change: transform; transform: translate3d(${-BROOM_W - 10}px,0,0); }
.tmt-broom-body { position: absolute; inset: 0; transform-origin: center; }
.tmt-wood { position: absolute; left: 0; top: 0; width: 16px; height: 100%;
    background: linear-gradient(90deg, #5a3719, #8a5a2c 55%, #6b4423); border-radius: 6px 0 0 6px; }
.tmt-bristles { position: absolute; left: 16px; top: 0; width: 48px; height: 100%;
    background:
        linear-gradient(90deg, rgba(0,0,0,.28), rgba(0,0,0,0) 40%, rgba(255,255,255,.12)),
        repeating-linear-gradient(0deg, #c89a3c 0 2px, #a47a28 2px 4px, #dcae55 4px 5px);
    border-radius: 0 10px 10px 0; box-shadow: 4px 0 10px rgba(0,0,0,.3); }
.tmt-handle { position: absolute; right: 100%; top: 50%; width: ${HANDLE_LEN}px; height: 16px; margin-top: -8px;
    transform-origin: right center; transform: rotate(${HANDLE_ANGLE}deg);
    background: linear-gradient(180deg, #a56f37, #6d4521); border-radius: 8px; }
.tmt-smear { position: absolute; right: ${BROOM_W - 6}px; top: 0; width: 170px; height: 100%;
    background: linear-gradient(270deg, rgba(190,25,15,.35), rgba(190,25,15,0)); }
`;

/* ---------------------------- спрайты ---------------------------- */

function getFlySprite(skin: Skin): HTMLCanvasElement {
    let c = flySprites.get(skin.id);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d")!;
    ctx.scale(2, 2);
    ctx.font = `52px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(skin.emoji, 32, 35);
    flySprites.set(skin.id, c);
    return c;
}

/** Рисуем пятно один раз в оффскрин-канвас, «гуу»-эффект делаем вручную (blur + порог по альфе). */
function genSprite(skin: Skin): Sprite {
    const S = rand(150, 230);
    const U = 240; // юнитов в спрайте (200 + поля под брызги)
    const px = Math.ceil(S * (U / 200) * dpr);
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    const k = px / U;
    ctx.scale(k, k);
    ctx.translate(20, 20);

    const circle = (x: number, y: number, r: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
    };

    ctx.filter = `blur(${3.5 * k}px)`;

    circle(100, 100, rand(30, 40), pick(skin.colors));
    for (let i = 0, n = randInt(5, 7); i < n; i++) {
        const a = rand(0, TAU), d = rand(18, 34);
        circle(100 + Math.cos(a) * d, 100 + Math.sin(a) * d, rand(14, 26), pick(skin.colors));
    }
    // брызги-лучи
    for (let i = 0, n = randInt(5, 9); i < n; i++) {
        const a = rand(0, TAU), d = rand(42, 62);
        ctx.fillStyle = pick(skin.colors);
        ctx.beginPath();
        ctx.ellipse(100 + Math.cos(a) * d, 100 + Math.sin(a) * d, rand(14, 30), rand(3.5, 7), a, 0, TAU);
        ctx.fill();
    }
    // капельки
    for (let i = 0, n = randInt(8, 14); i < n; i++) {
        const a = rand(0, TAU), d = rand(62, 92);
        circle(100 + Math.cos(a) * d, 100 + Math.sin(a) * d, rand(2.5, 9), pick(skin.colors));
    }
    ctx.filter = "none";

    // порог по альфе -> жидкие слипшиеся края
    const img = ctx.getImageData(0, 0, px, px);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) {
        const a = (d[i] / 255) * 20 - 8;
        d[i] = a <= 0 ? 0 : a >= 1 ? 255 : a * 255;
    }
    ctx.putImageData(img, 0, 0);

    // блик
    ctx.fillStyle = skin.gloss;
    ctx.beginPath();
    ctx.ellipse(100 + rand(-14, -4), 100 + rand(-14, -4), 13, 7, -0.5, 0, TAU);
    ctx.fill();
    // зёрнышки / косточки / кусочки
    const sd = skin.seeds;
    if (sd) {
        for (let i = 0, n = randInt(sd.n[0], sd.n[1]); i < n; i++) {
            const a = rand(0, TAU), dd = rand(0, 30);
            ctx.fillStyle = sd.fill;
            ctx.strokeStyle = sd.stroke;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.ellipse(100 + Math.cos(a) * dd, 100 + Math.sin(a) * dd, sd.rx, sd.ry, rand(0, 3), 0, TAU);
            ctx.fill();
            ctx.stroke();
        }
    }

    return { c, size: S * (U / 200) };
}

function poolOf(skin: Skin): Sprite[] {
    let p = pools.get(skin.id);
    if (!p) pools.set(skin.id, p = []);
    return p;
}

/** Заранее печём пятна для выбранного скина (для «микса» — понемногу для всех), по одному за тик. */
function fillSpritePool() {
    poolTimer = 0;
    if (!me) return;
    const id = settings.store.skin as string;
    const mix = id === "mix";
    const targets = mix ? SKINS : [SKIN_BY_ID.get(id) ?? SKINS[0]];
    const size = mix ? 3 : SPRITE_POOL;
    for (const s of targets) {
        const pool = poolOf(s);
        if (pool.length < size) {
            pool.push(genSprite(s));
            poolTimer = window.setTimeout(fillSpritePool, 16);
            return;
        }
    }
}

function warmUp() {
    if (!poolTimer && me) poolTimer = window.setTimeout(fillSpritePool, 50);
}

function drawSprite(ctx: CanvasRenderingContext2D, sp: Sprite, x: number, y: number, scale: number, rot: number) {
    const size = sp.size * scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.drawImage(sp.c, -size / 2, -size / 2, size, size);
    ctx.restore();
}

/* ---------------------------- канвасы ---------------------------- */

function sizeCanvas(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function createSheet(): Sheet {
    const c = document.createElement("canvas");
    const sheet: Sheet = { c, ctx: c.getContext("2d")!, splats: 0, skin: SKINS[0], sweeping: false, broom: null, wobble: null, raf: 0, idle: 0 };
    sizeCanvas(c, sheet.ctx);
    layer!.insertBefore(c, fxCanvas);
    sheets.add(sheet);
    return sheet;
}

function fitCanvases() {
    if (!fxCanvas || !fxCtx) return;
    const ndpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(cssW, window.innerWidth);
    const h = Math.max(cssH, window.innerHeight);
    if (w === cssW && h === cssH && ndpr === dpr) return;

    const oldW = cssW, oldH = cssH;
    cssW = w;
    cssH = h;
    dpr = ndpr;

    for (const { c, ctx } of sheets) {
        const snap = document.createElement("canvas");
        snap.width = c.width;
        snap.height = c.height;
        snap.getContext("2d")!.drawImage(c, 0, 0);
        sizeCanvas(c, ctx);
        ctx.drawImage(snap, 0, 0, oldW, oldH);
    }
    sizeCanvas(fxCanvas, fxCtx);
    dirty = null;
}

/* ---------------------------- анимационный цикл ---------------------------- */

function kick() {
    if (!raf) raf = requestAnimationFrame(frame);
}

function frame(now: number) {
    raf = 0;
    if (!fxCtx) return;

    if (dirty) fxCtx.clearRect(dirty[0], dirty[1], dirty[2] - dirty[0], dirty[3] - dirty[1]);

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const mark = (x: number, y: number, r: number) => {
        if (x - r < x0) x0 = x - r;
        if (y - r < y0) y0 = y - r;
        if (x + r > x1) x1 = x + r;
        if (y + r > y1) y1 = y + r;
    };

    // 1) приземление помидоров (до отрисовки пятен, чтобы не было пропущенного кадра)
    for (let i = flies.length - 1; i >= 0; i--) {
        const f = flies[i];
        if ((now - f.t0) / f.dur >= 1) {
            flies.splice(i, 1);
            landTomato(f.sheet, f.tx, f.ty, now, f.skin);
        }
    }

    // 2) брызги
    for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        const t = Math.max(0, (now - b.t0) / b.dur);
        if (t >= 1) { bits.splice(i, 1); continue; }
        const e = 1 - Math.pow(1 - t, 2.2);
        const x = b.x + b.dx * e;
        const y = b.y + b.dy * e + 45 * t * t;
        const r = Math.max(0.3, (b.size / 2) * (1 - 0.7 * t));
        fxCtx.globalAlpha = 1 - t;
        fxCtx.fillStyle = b.col;
        fxCtx.beginPath();
        fxCtx.arc(x, y, r, 0, TAU);
        fxCtx.fill();
        mark(x, y, r + 2);
    }
    fxCtx.globalAlpha = 1;

    // 3) «шлёп» пятна (пока анимируется — на fx, потом запекаем в base)
    for (let i = pops.length - 1; i >= 0; i--) {
        const p = pops[i];
        const t = Math.max(0, (now - p.t0) / POP_MS);
        if (t >= 1) {
            bake(p);
            pops.splice(i, 1);
            continue;
        }
        let s: number, a: number;
        if (t < 0.45) {
            const u = t / 0.45, e = 1 - (1 - u) * (1 - u);
            s = 0.15 + 1.03 * e;
            a = 0.4 + 0.6 * e;
        } else if (t < 0.75) {
            s = 1.18 - 0.21 * ((t - 0.45) / 0.3);
            a = 1;
        } else {
            s = 0.97 + 0.03 * ((t - 0.75) / 0.25);
            a = 1;
        }
        fxCtx.globalAlpha = a * 0.96;
        drawSprite(fxCtx, p.sp, p.x, p.y, p.sc * s, p.rot);
        mark(p.x, p.y, p.sp.size * p.sc * 0.95);
    }
    fxCtx.globalAlpha = 1;

    // 4) потёки: след рисуется прямо в base (инкрементально), голова — на fx
    for (let i = drips.length - 1; i >= 0; i--) {
        const d = drips[i];
        const baseCtx = d.sheet.ctx;
        const el = now - d.t0 - d.delay;
        if (el < 0) continue;
        const p = clamp(el / d.dur, 0, 1);
        const e = 1 - Math.pow(1 - p, 2.6);
        const len = d.h * e;
        const nx = d.x + Math.sin(len * 0.04 + d.ph) * 1.2;
        const w = d.w * (1 - 0.35 * e);

        baseCtx.strokeStyle = d.col;
        baseCtx.lineWidth = w;
        baseCtx.lineCap = "round";
        baseCtx.beginPath();
        baseCtx.moveTo(d.lx, d.y + d.len);
        baseCtx.lineTo(nx, d.y + len);
        baseCtx.stroke();
        d.len = len;
        d.lx = nx;

        const hr = w * 0.8;
        if (p >= 1) {
            baseCtx.fillStyle = d.col;
            baseCtx.beginPath();
            baseCtx.arc(nx, d.y + len, hr, 0, TAU);
            baseCtx.fill();
            drips.splice(i, 1);
        } else {
            fxCtx.fillStyle = d.col;
            fxCtx.beginPath();
            fxCtx.arc(nx, d.y + len, hr, 0, TAU);
            fxCtx.fill();
            mark(nx, d.y + len, hr + 2);
        }
    }

    // 5) летящие предметы
    for (const f of flies) {
        const t = clamp((now - f.t0) / f.dur, 0, 1);
        const x = f.sx + (f.tx - f.sx) * t;
        const y = f.sy + (f.ty - f.sy) * t - f.arc * 4 * t * (1 - t);
        const sc = 1.5 - 0.65 * t;
        const size = 47 * sc;
        fxCtx.save();
        fxCtx.translate(x, y);
        fxCtx.rotate(((f.spin * t) * Math.PI) / 180);
        fxCtx.drawImage(getFlySprite(f.skin), -size / 2, -size / 2, size, size);
        fxCtx.restore();
        mark(x, y, size * 0.8);
    }

    dirty = x0 === Infinity ? null : [x0 - 3, y0 - 3, x1 + 3, y1 + 3];

    if (flies.length || pops.length || drips.length || bits.length) kick();
}

/* ---------------------------- бросок / приземление ---------------------------- */

function currentSkin(): Skin {
    const id = settings.store.skin as string;
    if (id === "mix") return pick(SKINS);
    return SKIN_BY_ID.get(id) ?? SKINS[0];
}

function launch(sheet: Sheet, skin: Skin, tx: number, ty: number) {
    if (!button || flies.length >= MAX_FLIES) return false;
    sheet.skin = skin;

    const r = button.getBoundingClientRect();
    const sx = r.left + r.width / 2;
    const sy = r.top + r.height / 2;
    const dist = Math.hypot(tx - sx, ty - sy);
    const dur = clamp(380 + dist * 0.35, 450, 900);

    flies.push({
        sheet, sx, sy, tx, ty, skin,
        t0: performance.now(),
        dur,
        arc: clamp(dist * 0.35, 80, 260),
        spin: rand(540, 900) * (Math.random() < 0.5 ? -1 : 1)
    });
    playWhoosh(dur, skin);
    kick();
    return true;
}

function throwTomato(tx: number, ty: number) {
    const skin = currentSkin();
    if (!me || !launch(me, skin, tx, ty) || !settings.store.shareMine) return;
    send({ k: "t", s: skin.id, x: tx / window.innerWidth, y: ty / window.innerHeight });
    shared = true;
}

function landTomato(sheet: Sheet, x: number, y: number, now: number, skin: Skin) {
    const pool = poolOf(skin);
    let sp = pool.length >= 3 ? pick(pool) : null;
    if (!sp) {
        sp = genSprite(skin);
        pool.push(sp);
    }
    const sc = rand(0.85, 1.15);
    const S = (sp.size / 1.2) * sc;

    pops.push({ sheet, sp, x, y, sc, rot: rand(0, TAU), t0: now });
    sheet.splats++;

    for (let i = 0, n = randInt(2, 4); i < n; i++) {
        const dx = x + rand(-0.2, 0.2) * S;
        const ph = rand(0, TAU);
        drips.push({
            sheet,
            x: dx,
            y: y + S * 0.05,
            w: (rand(5, 10) * S) / 190,
            h: rand(0.35, 0.9) * S,
            t0: now,
            delay: rand(250, 700),
            dur: rand(2500, 6000),
            len: 0,
            lx: dx + Math.sin(ph) * 1.2,
            ph,
            col: skin.drip
        });
    }

    for (let i = 0, n = randInt(8, 12); i < n; i++) {
        const a = rand(0, TAU), d = rand(30, 100);
        bits.push({
            x, y,
            dx: Math.cos(a) * d,
            dy: Math.sin(a) * d,
            size: rand(4, 10),
            col: pick(skin.colors),
            t0: now,
            dur: rand(350, 650)
        });
    }

    playSplat(skin);
}

function bake(p: Pop) {
    const { ctx } = p.sheet;
    ctx.globalAlpha = 0.96;
    drawSprite(ctx, p.sp, p.x, p.y, p.sc, p.rot);
    ctx.globalAlpha = 1;
}

/** Мгновенно доделываем всё движущееся на этом слое (перед уборкой веником). */
function flush(sheet: Sheet) {
    pops.filter(p => p.sheet === sheet).forEach(bake);
    for (const list of [flies, pops, drips] as { sheet: Sheet; }[][]) {
        for (let i = list.length - 1; i >= 0; i--) {
            if (list[i].sheet === sheet) list.splice(i, 1);
        }
    }
    kick();
}

/* ---------------------------- режимы / веник ---------------------------- */

function setActive(on: boolean) {
    active = on;
    if (on) getAudio(); // создаём AudioContext и декодируем звук заранее, чтобы первый шлёп не опоздал
    if (overlay) overlay.style.display = on ? "block" : "none";
    button?.classList.toggle("tmt-active", on);
    updateButton();
}

/** Эмодзи, подсказка и цвет кнопки под выбранный скин. */
function updateButton() {
    if (!button) return;
    const s = SKIN_BY_ID.get(settings.store.skin as string);
    const em = button.querySelector(".tmt-emoji");
    if (em) em.textContent = s?.emoji ?? "🎲";
    button.title = active ? "Прекратить кидаться" : `Кидаться: ${s?.label ?? "микс"}`;
    if (s) {
        button.style.setProperty("--tmt-lo", s.colors[0]);
        button.style.setProperty("--tmt-hi", `color-mix(in srgb, ${s.colors[0]} 60%, white)`);
    } else {
        button.style.removeProperty("--tmt-lo");
        button.style.removeProperty("--tmt-hi");
    }
}

function clearBroom(sheet: Sheet) {
    if (sheet.raf) cancelAnimationFrame(sheet.raf);
    clearTimeout(sheet.idle);
    sheet.wobble?.cancel();
    sheet.broom?.remove();
    sheet.raf = 0;
    sheet.wobble = sheet.broom = null;
}

function removeSheet(sheet: Sheet) {
    flush(sheet);
    clearBroom(sheet);
    sheet.c.remove();
    sheets.delete(sheet);
}

function finishSweep(sheet: Sheet) {
    if (sheet !== me) return removeSheet(sheet);
    clearBroom(sheet);
    sheet.ctx.clearRect(0, 0, cssW, cssH);
    sheet.splats = 0;
    sheet.sweeping = false;
    button?.classList.remove("tmt-busy");
}

function sweep(sheet: Sheet) {
    sheet.sweeping = true;
    if (sheet === me) button?.classList.add("tmt-busy");
    flush(sheet);

    const broom = document.createElement("div");
    broom.className = "tmt-broom";
    broom.innerHTML =
        `<div class="tmt-smear"></div>` +
        `<div class="tmt-broom-body"><div class="tmt-handle"></div><div class="tmt-wood"></div><div class="tmt-bristles"></div></div>`;
    const smear = broom.querySelector(".tmt-smear") as HTMLElement | null;
    if (smear) smear.style.background = `linear-gradient(270deg, color-mix(in srgb, ${sheet.skin.drip} 45%, transparent), transparent)`;
    document.body.appendChild(broom);
    sheet.broom = broom;

    sheet.wobble = (broom.querySelector(".tmt-broom-body") as HTMLElement).animate(
        [{ transform: "rotate(-1.3deg)" }, { transform: "rotate(1.3deg)" }],
        { duration: 230, direction: "alternate", iterations: Infinity, easing: "ease-in-out" }
    );

    const W = window.innerWidth;
    const from = -BROOM_W - 10; // стартуем полностью за левым краем
    const to = W + BROOM_EXIT; // уезжаем так, чтобы и щётка, и ручка ушли за правый край
    const duration = clamp((to - from) * 1.1, 2000, 3600);
    const t0 = performance.now();
    let prevEdge = 0;

    const step = (now: number) => {
        const t = clamp((now - t0) / duration, 0, 1);
        const p = 0.5 - 0.5 * Math.cos(Math.PI * t); // плавный разгон и торможение
        const x = from + (to - from) * p;
        broom.style.transform = `translate3d(${x}px,0,0)`;

        // стираем всё, что левее переднего края щётки
        const edge = x + BROOM_W;
        if (edge > prevEdge) {
            sheet.ctx.clearRect(Math.max(0, prevEdge - 2), 0, edge - prevEdge + 4, cssH);
            prevEdge = edge;
        }

        if (t < 1) sheet.raf = requestAnimationFrame(step);
        else finishSweep(sheet);
    };
    sheet.raf = requestAnimationFrame(step);
}

function stopAndSweep() {
    if (!me || !active || me.sweeping) return;
    setActive(false);
    if (me.splats > 0 || flies.some(f => f.sheet === me) || pops.some(p => p.sheet === me)) {
        shareSweep();
        sweep(me);
    }
}

function toggle() {
    if (me?.sweeping) return;
    if (active) stopAndSweep();
    else setActive(true);
}

/* ---------------------------- чужие броски ---------------------------- */

function shareSweep() {
    if (shared) send({ k: "s" });
    shared = false;
}

function sweepRemote(from: string) {
    const sheet = remotes.get(from);
    if (!sheet) return;
    remotes.delete(from);
    clearTimeout(sheet.idle);
    sweep(sheet);
}

function dropRemotes() {
    remotes.clear();
    for (const sheet of [...sheets]) if (sheet !== me) removeSheet(sheet);
}

function onRemote(from: string, msg: Msg) {
    if (!settings.store.seeOthers) return;
    if (msg.k === "s") return sweepRemote(from);
    const skin = SKIN_BY_ID.get(msg.s);
    if (msg.k !== "t" || !skin || document.hidden || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;

    let sheet = remotes.get(from);
    if (!sheet) {
        if (sheets.size > MAX_REMOTE) return;
        remotes.set(from, sheet = createSheet());
    }
    clearTimeout(sheet.idle);
    sheet.idle = window.setTimeout(() => sweepRemote(from), IDLE_MS);
    launch(sheet, skin, clamp(msg.x, 0, 1) * window.innerWidth, clamp(msg.y, 0, 1) * window.innerHeight);
}

function syncNet() {
    if (settings.store.seeOthers || settings.store.shareMine) {
        setRoom(SelectedChannelStore.getChannelId());
        startNet(onRemote);
    } else stopNet();
}

const onKey = (e: KeyboardEvent) => {
    if (active && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stopAndSweep();
    }
};

const onResize = () => fitCanvases();

/* ---------------------------- mount / unmount ---------------------------- */

function mount() {
    styleEl = document.createElement("style");
    styleEl.id = "tmt-style";
    styleEl.textContent = css;
    document.head.appendChild(styleEl);

    layer = document.createElement("div");
    layer.className = "tmt-layer";
    fxCanvas = document.createElement("canvas");
    layer.append(fxCanvas);
    document.body.appendChild(layer);
    fxCtx = fxCanvas.getContext("2d");
    cssW = cssH = 0;
    fitCanvases();
    me = createSheet();

    warmUp();

    overlay = document.createElement("div");
    overlay.className = "tmt-overlay";
    overlay.addEventListener("pointerdown", e => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button === 0 && active && !me?.sweeping) throwTomato(e.clientX, e.clientY);
    });
    overlay.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); });
    overlay.addEventListener("contextmenu", e => e.preventDefault());
    document.body.appendChild(overlay);

    button = document.createElement("button");
    button.type = "button";
    button.className = "tmt-btn";
    button.innerHTML = `<span class="tmt-emoji">🍅</span><span class="tmt-label">Прекратить</span>`;
    button.addEventListener("click", toggle);
    document.body.appendChild(button);
    updateButton();

    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    syncNet();
}

function unmount() {
    shareSweep();
    stopNet();
    dropRemotes();
    if (me) removeSheet(me);
    me = null;

    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", onResize);

    if (raf) cancelAnimationFrame(raf);
    clearTimeout(poolTimer);
    raf = poolTimer = 0;

    flies.length = pops.length = drips.length = bits.length = 0;
    pools.clear();
    active = false;
    dirty = null;

    [button, overlay, layer, styleEl].forEach(e => e?.remove());
    button = overlay = layer = styleEl = null;
    fxCanvas = null;
    fxCtx = null;
    flySprites.clear();

    if (audioCtx) {
        audioCtx.close().catch(() => { });
        audioCtx = null;
        master = null;
        noiseBuf = null;
        sampleBufs.clear();
        voices = 0;
    }
}

export default definePlugin({
    name: "TomatoThrow",
    description: "Кнопка справа снизу: включает прицел, клик бросает помидор (или говно, банан, арбуз и т.д. — скин в настройках) в экран, пятна остаются. «Прекратить» — и веник всё сметает. Броски других людей с этим плагином видно в том же канале.",
    authors: [{ name: "you", id: 0n }],
    settings,

    flux: {
        CHANNEL_SELECT({ channelId }: { channelId: string | null; }) {
            shareSweep();
            dropRemotes();
            setRoom(channelId);
        }
    },

    start: mount,
    stop: unmount
});