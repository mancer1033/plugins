/*
 * UISounds v2 — звуки интерфейса и фоновая атмосфера для Discord (Equicord)
 *
 * Звуки интерфейса: наведение, клик, окна, меню, каналы, печать, отправка сообщения.
 * Фон: дождь, гроза, океан, ветер, камин, космос, lo-fi аккорды.
 * Всё синтезируется через Web Audio API — внешние файлы не нужны.
 */

import { addMessagePreSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher } from "@webpack/common";

type Kind = "hover" | "click" | "open" | "close" | "menu" | "navigate" | "typing" | "send";
type NoiseKind = "white" | "pink" | "brown";

interface Voice {
    type: OscillatorType | "noise";
    f: number;          // частота (для шума — центральная частота фильтра), Гц
    to?: number;        // конечная частота (глиссандо)
    d: number;          // длительность, сек
    v: number;          // громкость 0..1
    delay?: number;     // задержка старта, сек
    attack?: number;    // время нарастания, сек
    noise?: NoiseKind;  // цвет шума
    filter?: { type: BiquadFilterType; f: number; to?: number; q?: number };
}

// ---------- Настройки ----------

const settings = definePluginSettings({
    volume: {
        type: OptionType.SLIDER,
        description: "Общая громкость звуков интерфейса",
        markers: [0, 10, 25, 50, 75, 100],
        default: 40,
        stickToMarkers: false
    },
    pack: {
        type: OptionType.SELECT,
        description: "Набор звуков интерфейса",
        options: [
            { label: "Мягкий", value: "soft", default: true },
            { label: "Чёткий", value: "crisp" },
            { label: "Ретро (8-бит)", value: "retro" },
            { label: "Пузырьки", value: "bubble" },
            { label: "Хрусталь", value: "glass" },
            { label: "Механика", value: "mechanical" },
            { label: "Sci-Fi", value: "scifi" },
            { label: "Дерево (маримба)", value: "wood" }
        ],
        // небольшое превью при смене набора
        onChange: () => { setTimeout(() => play("open"), 0); }
    },
    hover: {
        type: OptionType.BOOLEAN,
        description: "Звук при наведении на кнопки, вкладки и пункты меню",
        default: true
    },
    click: {
        type: OptionType.BOOLEAN,
        description: "Звук при клике",
        default: true
    },
    windows: {
        type: OptionType.BOOLEAN,
        description: "Звук при открытии/закрытии окон, настроек и попапов",
        default: true
    },
    menus: {
        type: OptionType.BOOLEAN,
        description: "Звук при открытии контекстного меню",
        default: true
    },
    navigate: {
        type: OptionType.BOOLEAN,
        description: "Звук при переключении каналов",
        default: false
    },
    typing: {
        type: OptionType.BOOLEAN,
        description: "Звук при печати в поле ввода (как клавиатура)",
        default: false
    },
    send: {
        type: OptionType.BOOLEAN,
        description: "Звук при отправке сообщения",
        default: true
    },
    onlyFocused: {
        type: OptionType.BOOLEAN,
        description: "Не играть звуки интерфейса, когда окно Discord не в фокусе",
        default: true
    },
    extraSelector: {
        type: OptionType.STRING,
        description: "Дополнительный CSS-селектор для hover/click звуков (необязательно)",
        default: ""
    },

    // ----- Фоновые звуки -----
    ambient: {
        type: OptionType.SELECT,
        description: "Фоновый звук",
        options: [
            { label: "Выключен", value: "off", default: true },
            { label: "Дождь", value: "rain" },
            { label: "Гроза", value: "storm" },
            { label: "Океан", value: "ocean" },
            { label: "Ветер", value: "wind" },
            { label: "Камин", value: "fire" },
            { label: "Космос", value: "space" },
            { label: "Lo-fi аккорды", value: "pad" }
        ],
        onChange: () => { setTimeout(refreshAmbient, 0); }
    },
    ambientVolume: {
        type: OptionType.SLIDER,
        description: "Громкость фонового звука",
        markers: [0, 10, 25, 50, 75, 100],
        default: 30,
        stickToMarkers: false,
        onChange: () => { setTimeout(refreshAmbient, 0); }
    },
    ambientPauseInVoice: {
        type: OptionType.BOOLEAN,
        description: "Отключать фон, пока ты в голосовом канале",
        default: true,
        onChange: () => { setTimeout(refreshAmbient, 0); }
    },
    ambientOnlyFocused: {
        type: OptionType.BOOLEAN,
        description: "Отключать фон, когда окно Discord не в фокусе",
        default: false,
        onChange: () => { setTimeout(refreshAmbient, 0); }
    }
});

// ---------- Описание звуков ----------

const tone = (
    type: OscillatorType, f: number, d: number, v: number,
    to?: number, delay?: number, filter?: Voice["filter"]
): Voice => ({ type, f, to, d, v, delay, filter });

const noise = (
    f: number, d: number, v: number, q = 1, delay = 0,
    ftype: BiquadFilterType = "bandpass", kind: NoiseKind = "white"
): Voice => ({ type: "noise", noise: kind, f, d, v, delay, filter: { type: ftype, f, q } });

const SOFT: Record<Kind, Voice[]> = {
    hover: [tone("sine", 1300, 0.04, 0.22)],
    click: [tone("sine", 760, 0.07, 0.55, 520)],
    open: [tone("sine", 520, 0.12, 0.5), tone("sine", 780, 0.16, 0.45, undefined, 0.06)],
    close: [tone("sine", 780, 0.1, 0.45), tone("sine", 520, 0.14, 0.45, undefined, 0.05)],
    menu: [tone("sine", 900, 0.08, 0.4, 1150)],
    navigate: [tone("sine", 620, 0.06, 0.35, 700)],
    typing: [tone("sine", 1000, 0.025, 0.18, 700)],
    send: [tone("sine", 500, 0.14, 0.4, 900), tone("sine", 900, 0.12, 0.35, 1200, 0.07)]
};

const BUBBLE: Record<Kind, Voice[]> = {
    hover: [tone("sine", 600, 0.05, 0.28, 1000)],
    click: [tone("sine", 320, 0.1, 0.6, 900)],
    open: [tone("sine", 350, 0.1, 0.5, 800), tone("sine", 500, 0.12, 0.45, 1100, 0.07)],
    close: [tone("sine", 900, 0.1, 0.45, 400), tone("sine", 650, 0.12, 0.4, 300, 0.07)],
    menu: [tone("sine", 420, 0.08, 0.45, 1000)],
    navigate: [tone("sine", 450, 0.07, 0.35, 800)],
    typing: [tone("sine", 700, 0.03, 0.22, 1100)],
    send: [
        tone("sine", 300, 0.09, 0.5, 700),
        tone("sine", 450, 0.09, 0.5, 900, 0.06),
        tone("sine", 650, 0.12, 0.5, 1300, 0.12)
    ]
};

const GLASS: Record<Kind, Voice[]> = {
    hover: [tone("sine", 2600, 0.07, 0.14)],
    click: [tone("sine", 1760, 0.18, 0.4), tone("sine", 3520, 0.1, 0.14)],
    open: [
        tone("sine", 1047, 0.25, 0.35),
        tone("sine", 1319, 0.25, 0.33, undefined, 0.07),
        tone("sine", 1568, 0.3, 0.3, undefined, 0.14)
    ],
    close: [
        tone("sine", 1568, 0.25, 0.3),
        tone("sine", 1319, 0.25, 0.33, undefined, 0.07),
        tone("sine", 1047, 0.3, 0.35, undefined, 0.14)
    ],
    menu: [tone("sine", 1568, 0.14, 0.3), tone("sine", 2093, 0.16, 0.25, undefined, 0.05)],
    navigate: [tone("sine", 1319, 0.12, 0.28)],
    typing: [tone("sine", 3100, 0.03, 0.12)],
    send: [
        tone("sine", 1047, 0.12, 0.3),
        tone("sine", 1568, 0.12, 0.3, undefined, 0.06),
        tone("sine", 2093, 0.2, 0.28, undefined, 0.12)
    ]
};

const MECHANICAL: Record<Kind, Voice[]> = {
    hover: [noise(7000, 0.012, 0.12, 1, 0, "highpass")],
    click: [noise(2200, 0.035, 0.7, 1.5), tone("square", 150, 0.05, 0.3, 70)],
    open: [
        tone("triangle", 180, 0.12, 0.5, 360),
        noise(1200, 0.08, 0.3),
        tone("triangle", 360, 0.12, 0.4, 540, 0.08)
    ],
    close: [tone("triangle", 420, 0.1, 0.45, 210), noise(900, 0.06, 0.3, 1, 0.05)],
    menu: [noise(3000, 0.04, 0.4, 2), tone("square", 300, 0.03, 0.15, 200)],
    navigate: [noise(2500, 0.03, 0.4, 2)],
    typing: [noise(2000, 0.028, 0.55, 1.8), tone("square", 130, 0.04, 0.22, 65)],
    send: [noise(1500, 0.05, 0.5, 1.2), tone("square", 110, 0.08, 0.35, 55, 0.04)]
};

const SCIFI: Record<Kind, Voice[]> = {
    hover: [tone("square", 1900, 0.03, 0.1, 2500, 0, { type: "lowpass", f: 4000 })],
    click: [tone("sawtooth", 1100, 0.09, 0.3, 300, 0, { type: "lowpass", f: 2500, q: 3 })],
    open: [
        tone("sawtooth", 160, 0.28, 0.3, 800, 0, { type: "lowpass", f: 1800, q: 4 }),
        tone("sine", 1400, 0.12, 0.25, 2000, 0.18)
    ],
    close: [
        tone("sawtooth", 800, 0.28, 0.3, 160, 0, { type: "lowpass", f: 1800, q: 4 }),
        tone("sine", 1000, 0.1, 0.2, 500, 0.15)
    ],
    menu: [tone("square", 1000, 0.07, 0.18, 1700, 0, { type: "lowpass", f: 3500 })],
    navigate: [tone("square", 800, 0.06, 0.16, 1100, 0, { type: "lowpass", f: 3000 })],
    typing: [tone("square", 2200, 0.015, 0.08, undefined, 0, { type: "lowpass", f: 4000 })],
    send: [
        tone("sawtooth", 300, 0.22, 0.3, 1600, 0, { type: "lowpass", f: 2800, q: 3 }),
        noise(6000, 0.15, 0.15, 1, 0, "highpass")
    ]
};

const WOOD: Record<Kind, Voice[]> = {
    hover: [tone("sine", 880, 0.05, 0.25)],
    click: [tone("sine", 392, 0.14, 0.6), tone("sine", 1568, 0.05, 0.15)],
    open: [
        tone("sine", 392, 0.18, 0.5),
        tone("sine", 523, 0.18, 0.5, undefined, 0.08),
        tone("sine", 659, 0.22, 0.5, undefined, 0.16)
    ],
    close: [
        tone("sine", 659, 0.18, 0.5),
        tone("sine", 523, 0.18, 0.5, undefined, 0.08),
        tone("sine", 392, 0.22, 0.5, undefined, 0.16)
    ],
    menu: [tone("sine", 659, 0.12, 0.4), tone("sine", 1318, 0.04, 0.1)],
    navigate: [tone("sine", 523, 0.1, 0.35)],
    typing: [tone("sine", 300, 0.03, 0.3, 200), noise(1800, 0.02, 0.15)],
    send: [
        tone("sine", 523, 0.1, 0.45),
        tone("sine", 659, 0.1, 0.45, undefined, 0.06),
        tone("sine", 784, 0.1, 0.45, undefined, 0.12),
        tone("sine", 1047, 0.18, 0.45, undefined, 0.18)
    ]
};

function mapPack(src: Record<Kind, Voice[]>, fn: (v: Voice) => Voice) {
    const out = {} as Record<Kind, Voice[]>;
    for (const k of Object.keys(src) as Kind[]) out[k] = src[k].map(fn);
    return out;
}

const PACKS: Record<string, Record<Kind, Voice[]>> = {
    soft: SOFT,
    crisp: mapPack(SOFT, v => ({
        ...v,
        type: "triangle",
        f: v.f * 1.3,
        to: v.to && v.to * 1.3,
        d: v.d * 0.7
    })),
    retro: mapPack(SOFT, v => ({ ...v, type: "square", v: v.v * 0.35 })),
    bubble: BUBBLE,
    glass: GLASS,
    mechanical: MECHANICAL,
    scifi: SCIFI,
    wood: WOOD
};

// Минимальный интервал между звуками одного типа (мс), чтобы не было каши
const MIN_GAP: Record<Kind, number> = {
    hover: 35,
    click: 30,
    open: 120,
    close: 120,
    menu: 80,
    navigate: 120,
    typing: 20,
    send: 150
};

// Этим звукам добавляем лёгкую случайную вариацию высоты — звучит живее
const JITTER = new Set<Kind>(["hover", "click", "typing"]);

// ---------- Аудио-ядро ----------

let ctx: AudioContext | null = null;
let noiseCache: Partial<Record<NoiseKind, AudioBuffer>> = {};

const lastPlayed: Record<Kind, number> = {
    hover: 0, click: 0, open: 0, close: 0, menu: 0, navigate: 0, typing: 0, send: 0
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function getCtx(): AudioContext | null {
    try {
        ctx ??= new AudioContext();
        if (ctx.state === "suspended") void ctx.resume();
        return ctx;
    } catch {
        return null;
    }
}

/** Буфер шума на 8 секунд (белый/розовый/коричневый), с затуханием по краям для бесшовной петли. */
function getNoise(ac: AudioContext, kind: NoiseKind): AudioBuffer {
    const cached = noiseCache[kind];
    if (cached) return cached;

    const len = ac.sampleRate * 8;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);

    let last = 0;
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;

    for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (kind === "white") {
            data[i] = w;
        } else if (kind === "brown") {
            last = (last + 0.02 * w) / 1.02;
            data[i] = last * 3.5;
        } else {
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.969 * b2 + w * 0.153852;
            b3 = 0.8665 * b3 + w * 0.3104856;
            b4 = 0.55 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.016898;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
            b6 = w * 0.115926;
        }
    }

    const fade = Math.floor(ac.sampleRate * 0.03);
    for (let i = 0; i < fade; i++) {
        const k = i / fade;
        data[i] *= k;
        data[len - 1 - i] *= k;
    }

    noiseCache[kind] = buf;
    return buf;
}

function playVoice(ac: AudioContext, v: Voice, dest: AudioNode, master: number, pitch = 1) {
    const start = ac.currentTime + (v.delay ?? 0);
    const end = start + v.d;

    const gain = ac.createGain();
    const peak = Math.max(v.v * master, 0.0002);
    const attack = Math.min(v.attack ?? 0.006, v.d * 0.5);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    let source: AudioScheduledSourceNode;
    if (v.type === "noise") {
        const src = ac.createBufferSource();
        const buffer = getNoise(ac, v.noise ?? "white");
        src.buffer = buffer;
        src.start(start, Math.random() * Math.max(0, buffer.duration - v.d - 0.2));
        source = src;
    } else {
        const osc = ac.createOscillator();
        osc.type = v.type;
        osc.frequency.setValueAtTime(v.f * pitch, start);
        if (v.to) osc.frequency.exponentialRampToValueAtTime(v.to * pitch, end);
        osc.start(start);
        source = osc;
    }

    let node: AudioNode = source;
    if (v.filter) {
        const f = ac.createBiquadFilter();
        f.type = v.filter.type;
        f.frequency.setValueAtTime(v.filter.f * (v.type === "noise" ? pitch : 1), start);
        if (v.filter.to) f.frequency.exponentialRampToValueAtTime(v.filter.to, end);
        f.Q.value = v.filter.q ?? 1;
        node.connect(f);
        node = f;
    }

    node.connect(gain).connect(dest);
    source.stop(end + 0.05);
}

function play(kind: Kind) {
    const { volume, pack, onlyFocused } = settings.store;
    if (volume <= 0) return;
    if (onlyFocused && !document.hasFocus()) return;

    const t = performance.now();
    if (t - lastPlayed[kind] < MIN_GAP[kind]) return;
    lastPlayed[kind] = t;

    const ac = getCtx();
    if (!ac) return;

    const voices = (PACKS[pack] ?? SOFT)[kind];
    const master = Math.pow(volume / 100, 2); // квадрат — удобнее регулировать на слух
    const pitch = JITTER.has(kind) ? 1 + (Math.random() - 0.5) * 0.08 : 1;

    for (const v of voices) playVoice(ac, v, ac.destination, master, pitch);
}

// ---------- Фоновые звуки ----------

interface Session {
    name: string;
    ac: AudioContext;
    out: GainNode;
    sources: AudioScheduledSourceNode[];
    cancels: (() => void)[];
    dead: boolean;
}

let session: Session | null = null;
let inVoice = false;
let windowFocused = true;
let running = false;

const mkGain = (ac: AudioContext, v: number) => {
    const g = ac.createGain();
    g.gain.value = v;
    return g;
};

const mkFilter = (ac: AudioContext, type: BiquadFilterType, f: number, q = 1) => {
    const n = ac.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
};

function noiseLoop(s: Session, kind: NoiseKind) {
    const src = s.ac.createBufferSource();
    src.buffer = getNoise(s.ac, kind);
    src.loop = true;
    src.start(0, Math.random() * 4);
    s.sources.push(src);
    return src;
}

function lfo(s: Session, freq: number, depth: number, target: AudioParam) {
    const o = s.ac.createOscillator();
    o.frequency.value = freq;
    const g = mkGain(s.ac, depth);
    o.connect(g).connect(target);
    o.start();
    s.sources.push(o);
}

function osc(s: Session, type: OscillatorType, f: number, dest: AudioNode) {
    const o = s.ac.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(dest);
    o.start();
    s.sources.push(o);
    return o;
}

/** Вызывает fn в случайные моменты времени (мс), пока сессия жива. */
function every(s: Session, min: number, max: number, fn: () => void) {
    let handle = 0;
    const tick = () => {
        if (s.dead) return;
        fn();
        handle = window.setTimeout(tick, rnd(min, max));
    };
    handle = window.setTimeout(tick, rnd(min, max));
    s.cancels.push(() => clearTimeout(handle));
}

function buildRain(s: Session) {
    const { ac, out } = s;

    noiseLoop(s, "pink")
        .connect(mkFilter(ac, "highpass", 500))
        .connect(mkFilter(ac, "lowpass", 9000))
        .connect(mkGain(ac, 0.55))
        .connect(out);

    const sizzleGain = mkGain(ac, 0.08);
    noiseLoop(s, "white")
        .connect(mkFilter(ac, "bandpass", 4500, 0.7))
        .connect(sizzleGain)
        .connect(out);
    lfo(s, 0.2, 0.04, sizzleGain.gain);

    // отдельные капли
    every(s, 30, 220, () => {
        const f = rnd(1800, 4500);
        playVoice(ac, { type: "sine", f, to: f * 0.7, d: rnd(0.015, 0.035), v: rnd(0.02, 0.08) }, out, 1);
    });
}

function buildStorm(s: Session) {
    buildRain(s);
    // раскаты грома
    every(s, 15000, 45000, () => {
        playVoice(s.ac, {
            type: "noise", noise: "brown", f: 200, d: 4.5, v: 0.9, attack: 0.5,
            filter: { type: "lowpass", f: 220, to: 60, q: 0.7 }
        }, s.out, 1);
    });
}

function buildOcean(s: Session) {
    const { ac, out } = s;

    const lp = mkFilter(ac, "lowpass", 700, 0.7);
    const g = mkGain(ac, 0.5);
    noiseLoop(s, "brown").connect(lp).connect(g).connect(out);
    lfo(s, 0.09, 450, lp.frequency);
    lfo(s, 0.09, 0.3, g.gain);

    // пена
    const hissGain = mkGain(ac, 0.03);
    noiseLoop(s, "white").connect(mkFilter(ac, "highpass", 3000)).connect(hissGain).connect(out);
    lfo(s, 0.09, 0.025, hissGain.gain);
}

function buildWind(s: Session) {
    const { ac, out } = s;

    const bp = mkFilter(ac, "bandpass", 600, 0.6);
    const g = mkGain(ac, 0.7);
    noiseLoop(s, "pink").connect(bp).connect(g).connect(out);
    lfo(s, 0.05, 300, bp.frequency);
    lfo(s, 0.13, 150, bp.frequency);
    lfo(s, 0.07, 0.3, g.gain);
}

function buildFire(s: Session) {
    const { ac, out } = s;

    const g = mkGain(ac, 0.5);
    noiseLoop(s, "brown").connect(mkFilter(ac, "lowpass", 700)).connect(g).connect(out);
    lfo(s, 0.3, 0.1, g.gain);

    const pop = () => {
        const f = rnd(1200, 5000);
        playVoice(ac, {
            type: "noise", noise: "white", f, d: rnd(0.008, 0.04), v: rnd(0.15, 0.7),
            filter: { type: "bandpass", f, q: 1.5 }
        }, out, 1);
    };
    every(s, 40, 450, () => {
        pop();
        if (Math.random() < 0.25) setTimeout(pop, rnd(15, 60));
    });
}

function buildSpace(s: Session) {
    const { ac, out } = s;

    const lp = mkFilter(ac, "lowpass", 500, 0.8);
    lp.connect(out);
    lfo(s, 0.07, 200, lp.frequency);

    const layers: [OscillatorType, number, number][] = [
        ["sine", 55, 0.14], ["triangle", 55.4, 0.1],
        ["sine", 82.41, 0.1], ["triangle", 110.3, 0.07]
    ];
    for (const [type, f, vol] of layers) osc(s, type, f, mkGain(ac, vol)).disconnect(), void 0;
    // (пересоздаём правильно ниже — с реальными подключениями)
    for (const [type, f, vol] of layers) {
        const g = mkGain(ac, vol);
        g.connect(lp);
        osc(s, type, f, g);
    }

    // мерцающий верхний слой
    const shimmer = mkGain(ac, 0.015);
    osc(s, "sine", 1318.5, shimmer);
    shimmer.connect(out);
    lfo(s, 0.17, 0.012, shimmer.gain);

    // редкие «пинги»
    const notes = [659.25, 783.99, 987.77, 1318.5];
    every(s, 6000, 14000, () => {
        playVoice(s.ac, {
            type: "sine", f: notes[Math.floor(Math.random() * notes.length)],
            d: 3.2, v: 0.06, attack: 0.05
        }, out, 1);
    });
}

const CHORDS = [
    [220, 261.63, 329.63, 392],      // Am7
    [174.61, 220, 261.63, 329.63],   // Fmaj7
    [261.63, 329.63, 392, 493.88],   // Cmaj7
    [196, 246.94, 293.66, 329.63]    // G6
];

function buildPad(s: Session) {
    const { ac, out } = s;

    const lp = mkFilter(ac, "lowpass", 900, 0.5);
    lp.connect(out);

    // тихий «винил»
    every(s, 80, 700, () => {
        const f = rnd(2000, 7000);
        playVoice(ac, {
            type: "noise", noise: "white", f, d: rnd(0.005, 0.02), v: rnd(0.02, 0.1),
            filter: { type: "bandpass", f, q: 1 }
        }, out, 1);
    });

    let i = 0;
    let handle = 0;
    const next = () => {
        if (s.dead) return;
        const now = ac.currentTime;
        const chord = CHORDS[i % CHORDS.length];
        i++;

        const voices: [number, number][] = [];
        for (const f of chord) voices.push([f, -5], [f, 5]);
        voices.push([chord[0] / 2, 0]); // бас

        for (const [f, detune] of voices) {
            const o = ac.createOscillator();
            o.type = f < 130 ? "sine" : "triangle";
            o.frequency.value = f;
            o.detune.value = detune;

            const g = ac.createGain();
            const peak = f < 130 ? 0.1 : 0.045;
            g.gain.setValueAtTime(0, now);
            g.gain.linearRampToValueAtTime(peak, now + 2);
            g.gain.setValueAtTime(peak, now + 4);
            g.gain.linearRampToValueAtTime(0, now + 7);

            o.connect(g).connect(lp);
            o.start(now);
            o.stop(now + 7.1);
        }
        handle = window.setTimeout(next, 6000);
    };
    next();
    s.cancels.push(() => clearTimeout(handle));
}

const AMBIENTS: Record<string, (s: Session) => void> = {
    rain: buildRain,
    storm: buildStorm,
    ocean: buildOcean,
    wind: buildWind,
    fire: buildFire,
    space: buildSpace,
    pad: buildPad
};

const ambientTarget = () => Math.pow(settings.store.ambientVolume / 100, 2) * 0.9;

function startAmbient(name: string) {
    const builder = AMBIENTS[name];
    const ac = getCtx();
    if (!builder || !ac) return;

    const out = mkGain(ac, 0);
    out.connect(ac.destination);

    const s: Session = { name, ac, out, sources: [], cancels: [], dead: false };
    session = s;
    builder(s);
    out.gain.setTargetAtTime(ambientTarget(), ac.currentTime, 1.2); // плавное появление
}

function stopAmbient(immediate = false) {
    const s = session;
    if (!s) return;
    session = null;
    s.dead = true;
    s.cancels.forEach(c => c());

    const finish = () => {
        for (const n of s.sources) {
            try { n.stop(); } catch { /* уже остановлен */ }
        }
        try { s.out.disconnect(); } catch { /* уже отключён */ }
    };

    if (immediate) return finish();

    try { s.out.gain.setTargetAtTime(0, s.ac.currentTime, 0.3); } catch { /* контекст закрыт */ }
    setTimeout(finish, 2000);
}

function refreshAmbient() {
    if (!running) return;
    const { ambient, ambientVolume, ambientPauseInVoice, ambientOnlyFocused } = settings.store;

    const shouldPlay =
        ambient !== "off" &&
        ambientVolume > 0 &&
        !(ambientPauseInVoice && inVoice) &&
        !(ambientOnlyFocused && !windowFocused);

    if (!shouldPlay) {
        stopAmbient();
        return;
    }

    if (session && session.name === ambient) {
        session.out.gain.setTargetAtTime(ambientTarget(), session.ac.currentTime, 0.4);
        return;
    }

    stopAmbient();
    startAmbient(ambient);
}

// ---------- Наведение, клики, печать ----------

const BASE_SELECTOR = [
    "button",
    "a[href]",
    "[role=\"button\"]",
    "[role=\"tab\"]",
    "[role=\"menuitem\"]",
    "[role=\"menuitemcheckbox\"]",
    "[role=\"menuitemradio\"]",
    "[role=\"option\"]",
    "[role=\"switch\"]",
    "[role=\"checkbox\"]",
    "[role=\"radio\"]",
    "[role=\"treeitem\"]",
    "[role=\"link\"]",
    "input[type=\"checkbox\"]",
    "input[type=\"radio\"]"
].join(",");

const EDITABLE = "[role=\"textbox\"], textarea, [contenteditable=\"true\"], " +
    "input:not([type=\"checkbox\"]):not([type=\"radio\"]):not([type=\"range\"])";

const NON_TYPING_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "Escape"]);

function interactiveFrom(target: EventTarget | null): Element | null {
    if (!(target instanceof Element)) return null;
    const extra = settings.store.extraSelector?.trim();
    const selector = extra ? `${BASE_SELECTOR},${extra}` : BASE_SELECTOR;
    try {
        const el = target.closest(selector);
        if (!el || el.getAttribute("aria-disabled") === "true") return null;
        if ((el as HTMLButtonElement).disabled) return null;
        return el;
    } catch {
        // некорректный пользовательский селектор
        return null;
    }
}

let lastHover: Element | null = null;

const onMouseOver = (e: MouseEvent) => {
    if (!settings.store.hover) return;
    const el = interactiveFrom(e.target);
    if (!el) {
        lastHover = null;
        return;
    }
    if (el === lastHover) return;
    lastHover = el;
    play("hover");
};

const onPointerDown = (e: PointerEvent) => {
    // первый жест пользователя «разблокирует» звук (в т.ч. для фона)
    if (ctx?.state === "suspended") void ctx.resume();

    if (!settings.store.click || e.button !== 0) return;
    if (interactiveFrom(e.target)) play("click");
};

const onKeyDown = (e: KeyboardEvent) => {
    if (!settings.store.typing || e.repeat || e.ctrlKey || e.metaKey) return;
    if (NON_TYPING_KEYS.has(e.key)) return;
    const target = e.target as Element | null;
    if (target?.closest?.(EDITABLE)) play("typing");
};

const onWindowFocus = () => { windowFocused = true; refreshAmbient(); };
const onWindowBlur = () => { windowFocused = false; refreshAmbient(); };

// ---------- Окна, попапы, меню ----------

let observer: MutationObserver | null = null;

function classify(node: Node, added: boolean) {
    if (!(node instanceof HTMLElement)) return;
    const has = (sel: string) => node.matches(sel) || !!node.querySelector(sel);

    if (settings.store.windows && has("[role=\"dialog\"]")) {
        play(added ? "open" : "close");
        return;
    }
    if (added && settings.store.menus && has("[role=\"menu\"]")) {
        play("menu");
    }
}

function startObserver() {
    observer = new MutationObserver(mutations => {
        for (const m of mutations) {
            m.addedNodes.forEach(n => classify(n, true));
            m.removedNodes.forEach(n => classify(n, false));
        }
    });

    // Модалки, попапы и меню рендерятся внутри layerContainer — следим только за ним,
    // это заметно дешевле, чем наблюдать за всем документом.
    const containers = document.querySelectorAll("[class*=\"layerContainer\"]");
    if (containers.length) {
        containers.forEach(c => observer!.observe(c, { childList: true, subtree: true }));
    } else {
        observer.observe(document.body, { childList: true, subtree: true });
    }
}

// ---------- Flux-события и отправка сообщений ----------

let startedAt = 0;

const onLayerPush = () => { if (settings.store.windows) play("open"); };
const onLayerPop = () => { if (settings.store.windows) play("close"); };

const onChannelSelect = () => {
    // CHANNEL_SELECT срабатывает при запуске — пропускаем первые секунды
    if (!settings.store.navigate || Date.now() - startedAt < 3000) return;
    play("navigate");
};

const onVoiceChannelSelect = (e: { channelId?: string | null; }) => {
    inVoice = !!e?.channelId;
    refreshAmbient();
};

const onPreSend = () => {
    if (settings.store.send) play("send");
};

// ---------- Плагин ----------

export default definePlugin({
    name: "UISounds",
    description: "Звуки интерфейса (hover, клики, окна, печать, отправка) и фоновая атмосфера: дождь, океан, камин и др.",
    authors: [{ name: "you", id: 0n }],
    dependencies: ["MessageEventsAPI"],
    settings,

    start() {
        running = true;
        startedAt = Date.now();
        windowFocused = document.hasFocus();

        document.addEventListener("mouseover", onMouseOver, true);
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("focus", onWindowFocus);
        window.addEventListener("blur", onWindowBlur);

        startObserver();

        FluxDispatcher.subscribe("LAYER_PUSH", onLayerPush);
        FluxDispatcher.subscribe("LAYER_POP", onLayerPop);
        FluxDispatcher.subscribe("CHANNEL_SELECT", onChannelSelect);
        FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", onVoiceChannelSelect);
        addMessagePreSendListener(onPreSend);

        refreshAmbient();
    },

    stop() {
        running = false;

        document.removeEventListener("mouseover", onMouseOver, true);
        document.removeEventListener("pointerdown", onPointerDown, true);
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("focus", onWindowFocus);
        window.removeEventListener("blur", onWindowBlur);

        observer?.disconnect();
        observer = null;

        FluxDispatcher.unsubscribe("LAYER_PUSH", onLayerPush);
        FluxDispatcher.unsubscribe("LAYER_POP", onLayerPop);
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", onChannelSelect);
        FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", onVoiceChannelSelect);
        removeMessagePreSendListener(onPreSend);

        stopAmbient(true);
        lastHover = null;
        inVoice = false;
        noiseCache = {};
        void ctx?.close();
        ctx = null;
    }
});