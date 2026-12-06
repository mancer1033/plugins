/*
 * BioAnimator v3 — анимированная биография + живая строка для Equicord / Vencord
 * Положи в: src/userplugins/bioAnimator/index.ts
 *
 * Как работает:
 *  - Кадры считаются один раз (при смене настроек, а если есть {time} — раз в минуту).
 *  - Локально (только у тебя) кадры меняются каждые ~100 мс.
 *  - В настоящую биографию раз в N секунд уходит текущий кадр.
 *  - «Живая строка» (активность, как виджет с песней) обновляется каждые 4+ секунд,
 *    а таймер/полоску двигают клиенты зрителей сами.
 *
 * Переменные в тексте (необязательно): {time} {date} {weekday} {status}
 */

import { showNotification } from "@api/Notifications";
import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { findStoreLazy } from "@webpack";
import { FluxDispatcher, React, RestAPI, useState, UserProfileStore, UserStore } from "@webpack/common";

const log = new Logger("BioAnimator");
const EmojiStore = findStoreLazy("EmojiStore");
const PresenceStore = findStoreLazy("PresenceStore");

const CUSTOM_EMOJI = /<a?:\w{2,32}:\d{15,25}>/g;
const segmenter = new (Intl as any).Segmenter(undefined, { granularity: "grapheme" });
const MIN_INTERVAL = 5; // сек, ниже Discord почти наверняка ограничит биографию
const MAX_ERRORS = 5;

// ======================= ПИКСЕЛЬНЫЙ ШРИФТ (5 строк) =======================

const GLYPHS: Record<string, string[]> = {
    " ": ["..", "..", "..", "..", ".."],
    "A": [".#.", "#.#", "###", "#.#", "#.#"],
    "B": ["##.", "#.#", "##.", "#.#", "##."],
    "C": [".##", "#..", "#..", "#..", ".##"],
    "D": ["##.", "#.#", "#.#", "#.#", "##."],
    "E": ["###", "#..", "##.", "#..", "###"],
    "F": ["###", "#..", "##.", "#..", "#.."],
    "G": [".##", "#..", "#.#", "#.#", ".##"],
    "H": ["#.#", "#.#", "###", "#.#", "#.#"],
    "I": ["###", ".#.", ".#.", ".#.", "###"],
    "J": ["..#", "..#", "..#", "#.#", ".#."],
    "K": ["#.#", "#.#", "##.", "#.#", "#.#"],
    "L": ["#..", "#..", "#..", "#..", "###"],
    "M": ["#...#", "##.##", "#.#.#", "#...#", "#...#"],
    "N": ["#..#", "##.#", "#.##", "#..#", "#..#"],
    "O": [".#.", "#.#", "#.#", "#.#", ".#."],
    "P": ["##.", "#.#", "##.", "#..", "#.."],
    "Q": [".#.", "#.#", "#.#", "##.", ".##"],
    "R": ["##.", "#.#", "##.", "#.#", "#.#"],
    "S": [".##", "#..", ".#.", "..#", "##."],
    "T": ["###", ".#.", ".#.", ".#.", ".#."],
    "U": ["#.#", "#.#", "#.#", "#.#", "###"],
    "V": ["#.#", "#.#", "#.#", "#.#", ".#."],
    "W": ["#...#", "#...#", "#.#.#", "##.##", "#...#"],
    "X": ["#.#", "#.#", ".#.", "#.#", "#.#"],
    "Y": ["#.#", "#.#", ".#.", ".#.", ".#."],
    "Z": ["###", "..#", ".#.", "#..", "###"],
    // кириллица (одинаковые с латиницей берутся через ALIAS)
    "Б": ["###", "#..", "##.", "#.#", "##."],
    "Г": ["###", "#..", "#..", "#..", "#.."],
    "Д": ["###.", "#.#.", "#.#.", "####", "#..#"],
    "Ж": ["#.#.#", ".#.#.", "..#..", ".#.#.", "#.#.#"],
    "З": ["##.", "..#", ".#.", "..#", "##."],
    "И": ["#..#", "#.##", "##.#", "#..#", "#..#"],
    "Л": [".###", "#..#", "#..#", "#..#", "#..#"],
    "П": ["###", "#.#", "#.#", "#.#", "#.#"],
    "У": ["#.#", "#.#", ".##", "..#", "##."],
    "Ф": [".#.", "###", "#.#", "###", ".#."],
    "Ц": ["#..#.", "#..#.", "#..#.", "#####", "....#"],
    "Ч": ["#.#", "#.#", "###", "..#", "..#"],
    "Ш": ["#.#.#", "#.#.#", "#.#.#", "#.#.#", "#####"],
    "Щ": ["#.#.#", "#.#.#", "#.#.#", "#####", "....#"],
    "Ь": ["#..", "#..", "##.", "#.#", "##."],
    "Ы": ["#...#", "#...#", "##..#", "#.#.#", "##..#"],
    "Э": ["##.", "..#", ".##", "..#", "##."],
    "Ю": ["#.##.", "#.#.#", "###.#", "#.#.#", "#.##."],
    "Я": [".##", "#.#", ".##", "#.#", "#.#"],
    // цифры и символы
    "0": ["###", "#.#", "#.#", "#.#", "###"],
    "1": [".#.", "##.", ".#.", ".#.", "###"],
    "2": ["##.", "..#", ".#.", "#..", "###"],
    "3": ["##.", "..#", ".#.", "..#", "##."],
    "4": ["#.#", "#.#", "###", "..#", "..#"],
    "5": ["###", "#..", "##.", "..#", "##."],
    "6": [".##", "#..", "###", "#.#", "###"],
    "7": ["###", "..#", ".#.", ".#.", ".#."],
    "8": ["###", "#.#", "###", "#.#", "###"],
    "9": ["###", "#.#", "###", "..#", "##."],
    "!": ["#", "#", "#", ".", "#"],
    "?": ["##.", "..#", ".#.", "...", ".#."],
    ".": [".", ".", ".", ".", "#"],
    ",": [".", ".", ".", "#", "#"],
    ":": [".", "#", ".", "#", "."],
    "-": ["...", "...", "###", "...", "..."],
    "+": ["...", ".#.", "###", ".#.", "..."],
    "♥": [".#.#.", "#####", "#####", ".###.", "..#.."]
};
const ALIAS: Record<string, string> = {
    "А": "A", "В": "B", "Е": "E", "Ё": "E", "К": "K", "М": "M", "Н": "H", "О": "O",
    "Р": "P", "С": "C", "Т": "T", "Х": "X", "Й": "И", "Ъ": "Ь", "❤": "♥"
};

// ======================= РИСУНКИ (# = клетка) =======================

const HEART_BIG = [".##.##.", "#######", "#######", ".#####.", "..###..", "...#..."];
const HEART_SMALL = [".#.#.", "#####", ".###.", "..#.."];
const ARTS: Record<string, string[]> = {
    heart: HEART_BIG,
    star: ["...#...", "...#...", "#######", ".#####.", "..###..", ".##.##.", "##...##"],
    smiley: [".#####.", "#######", "##.#.##", "#######", "#.###.#", ".#####."],
    cat: ["#.....#", "##...##", "#######", "##.#.##", "#######", ".#####."],
    crown: ["#..#..#", "##.#.##", "#######", "#######", ".#####."],
    ghost: [".#####.", "#######", "##.#.##", "#######", "#######", "#.#.#.#"]
};

// ======================= ПАЛИТРЫ =======================

const PALETTES: Record<string, string[]> = {
    rainbow_hearts: ["❤️", "🧡", "💛", "💚", "💙", "💜"],
    pink: ["💖", "💗", "💓", "💞", "💕"],
    warm: ["❤️", "🧡", "💛", "🧡"],
    cold: ["💙", "🩵", "💜", "🩵"],
    squares: ["🟥", "🟧", "🟨", "🟩", "🟦", "🟪"],
    circles: ["🔴", "🟠", "🟡", "🟢", "🔵", "🟣"],
    moon: ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"],
    sparkle: ["⭐", "🌟", "✨", "💫"],
    fire: ["🔥", "🧡", "💛", "🧡"]
};

// ======================= UNICODE-ШРИФТЫ =======================

const FONTS: { up: number; low: number; dig?: number; }[] = [
    { up: 0x1D400, low: 0x1D41A, dig: 0x1D7CE }, // жирный
    { up: 0x1D5D4, low: 0x1D5EE, dig: 0x1D7EC }, // sans жирный
    { up: 0x1D468, low: 0x1D482 },               // жирный курсив
    { up: 0x1D4D0, low: 0x1D4EA },               // рукописный
    { up: 0x1D56C, low: 0x1D586 },               // фрактур
    { up: 0x1D670, low: 0x1D68A, dig: 0x1D7F6 }, // моно
    { up: 0x24B6, low: 0x24D0 },                 // в кружках
    { up: 0xFF21, low: 0xFF41, dig: 0xFF10 }     // полноширинный
];

const EQ_CHARS = "▁▂▃▄▅▆▇█";

// ======================= НАСТРОЙКИ =======================

function TextBox({ field, label, rows }: { field: "text" | "emotions" | "customFrames" | "offlineText" | "liveText"; label: string; rows: number; }) {
    const [value, setValue] = useState<string>(settings.store[field]);
    return React.createElement("div", { style: { marginBottom: 16 } },
        React.createElement("div", {
            style: { color: "var(--header-secondary)", fontSize: 12, fontWeight: 700, textTransform: "uppercase", marginBottom: 6 }
        }, label),
        React.createElement("textarea", {
            value,
            rows,
            onChange: (e: any) => {
                setValue(e.target.value);
                settings.store[field] = e.target.value;
            },
            style: {
                width: "100%", boxSizing: "border-box", resize: "vertical", padding: 8, borderRadius: 4,
                border: "none", outline: "none", fontFamily: "inherit", fontSize: 14,
                color: "var(--text-normal)", background: "var(--input-background, #1e1f22)"
            }
        })
    );
}

const heading = (label: string) => ({
    type: OptionType.COMPONENT as const,
    component: () => React.createElement("div", {
        style: {
            color: "var(--header-primary)", fontSize: 16, fontWeight: 700, margin: "22px 0 10px",
            paddingBottom: 4, borderBottom: "1px solid var(--background-modifier-accent)"
        }
    }, label)
});

const settings = definePluginSettings({
    // ---------- ТЕКСТ ----------
    h_text: heading("Текст"),
    text: { type: OptionType.STRING, description: "", default: "Привет\nя здесь", hidden: true },
    textBox: {
        type: OptionType.COMPONENT,
        component: () => React.createElement(TextBox, {
            field: "text",
            label: "Текст биографии (пиши как обычно, можно в несколько строк. Необязательные переменные: {time} {date} {weekday} {status})",
            rows: 4
        })
    },
    prefix: { type: OptionType.STRING, description: "Приставка перед текстом (например: ✦ )", default: "" },
    suffix: { type: OptionType.STRING, description: "Приставка после текста (например:  ✦)", default: "" },
    offlineText: { type: OptionType.STRING, description: "", default: "", hidden: true },
    offlineTextBox: {
        type: OptionType.COMPONENT,
        component: () => React.createElement(TextBox, {
            field: "offlineText",
            label: "Статичный текст для оффлайна/невидимки (пусто = вернуть твою прежнюю биографию)",
            rows: 3
        })
    },

    // ---------- АНИМАЦИЯ БИОГРАФИИ ----------
    h_anim: heading("Анимация биографии"),
    style: {
        type: OptionType.SELECT,
        description: "Анимация",
        options: [
            { label: "Бьющееся сердце + текст", value: "heart", default: true },
            { label: "Рисунок / слово из эмодзи (настрой ниже)", value: "pixel" },
            { label: "Текст + смена эмодзи/эмоций", value: "cycle" },
            { label: "Печатная машинка", value: "typewriter" },
            { label: "Напечатать и стереть", value: "typeerase" },
            { label: "Бегущая строка", value: "marquee" },
            { label: "Прыгающий эмодзи (сканер) + текст", value: "bounce" },
            { label: "Эквалайзер + текст", value: "equalizer" },
            { label: "Мерцающие звёзды вокруг текста", value: "twinkle" },
            { label: "Смена шрифтов (жирный, рукописный, моно…)", value: "fancy" },
            { label: "Часы из эмодзи-цифр + текст", value: "clock" },
            { label: "Свои кадры", value: "frames" }
        ]
    },

    h_pixel: heading("Рисунок / слово из эмодзи"),
    pixelSource: {
        type: OptionType.SELECT,
        description: "Что рисовать",
        options: [
            { label: "Твой текст (буквами из эмодзи)", value: "text", default: true },
            { label: "Сердце", value: "heart" },
            { label: "Звезда", value: "star" },
            { label: "Смайлик", value: "smiley" },
            { label: "Кот", value: "cat" },
            { label: "Корона", value: "crown" },
            { label: "Призрак", value: "ghost" }
        ]
    },
    pixelEffect: {
        type: OptionType.SELECT,
        description: "Эффект",
        options: [
            { label: "Волна цветов (по горизонтали)", value: "wave", default: true },
            { label: "Волна цветов (по вертикали)", value: "vwave" },
            { label: "Диагональная волна", value: "diagonal" },
            { label: "Пульс цвета", value: "pulse" },
            { label: "Мигание", value: "blink" },
            { label: "Проявление слева направо", value: "reveal" },
            { label: "Проявление снизу вверх", value: "reveal_up" },
            { label: "Бегущая строка", value: "scroll" },
            { label: "Выезд справа", value: "slide_in" },
            { label: "Мерцание (искры)", value: "sparkle" },
            { label: "Глитч", value: "glitch" },
            { label: "Дождь (капает сверху)", value: "rain" },
            { label: "Случайное заполнение", value: "fill" }
        ]
    },
    palette: {
        type: OptionType.SELECT,
        description: "Палитра эмодзи (для рисунка, сердца, сканера, эквалайзера)",
        options: [
            { label: "Радужные сердца", value: "rainbow_hearts", default: true },
            { label: "Розовые сердца", value: "pink" },
            { label: "Тёплые", value: "warm" },
            { label: "Холодные", value: "cold" },
            { label: "Квадраты", value: "squares" },
            { label: "Круги", value: "circles" },
            { label: "Фазы луны", value: "moon" },
            { label: "Звёзды", value: "sparkle" },
            { label: "Огонь", value: "fire" },
            { label: "Свои (поле ниже)", value: "custom" }
        ]
    },
    pixelEmojis: {
        type: OptionType.STRING,
        description: "Свои эмодзи для палитры «Свои» (через пробел). Лучше обычные: у кастомных запись длинная",
        default: "💎 🔮 🪐 🌌"
    },
    offCell: { type: OptionType.STRING, description: "Эмодзи для пустых клеток (фон). Можно полноширинный пробел для «невидимого» фона", default: "⬛" },
    textPosition: {
        type: OptionType.SELECT,
        description: "Где текст относительно рисунка (для сердца и рисунков)",
        options: [
            { label: "Под рисунком", value: "below", default: true },
            { label: "Над рисунком", value: "above" },
            { label: "Без текста", value: "none" }
        ]
    },
    gapLines: {
        type: OptionType.SLIDER,
        description: "Пустых строк между рисунком и текстом",
        markers: [0, 1, 2],
        stepSize: 1,
        default: 0
    },
    windowCols: {
        type: OptionType.SLIDER,
        description: "Ширина окна бегущей строки из эмодзи (в клетках)",
        markers: [4, 6, 8, 10, 12, 14, 16, 18],
        stepSize: 1,
        default: 10
    },

    h_text_styles: heading("Остальные анимации"),
    cycleSource: {
        type: OptionType.SELECT,
        description: "Что менять в «Текст + смена эмодзи/эмоций»",
        options: [
            { label: "Эмодзи и эмоции", value: "both", default: true },
            { label: "Только эмодзи", value: "emojis" },
            { label: "Только эмоции", value: "emotions" }
        ]
    },
    emojis: {
        type: OptionType.STRING,
        description: "Эмодзи для смены/печатной машинки. Через пробел. Кастомные: пиши :имя: (с твоих серверов) или <a:имя:id>",
        default: "😀 😎 🥰 😴 🔥 👀"
    },
    emotions: { type: OptionType.STRING, description: "", default: "(˶ᵔ ᵕ ᵔ˶)\n(╥﹏╥)\n(≧▽≦)\n(¬_¬)\n(ง •̀_•́)ง\n(╯°□°)╯", hidden: true },
    emotionsBox: {
        type: OptionType.COMPONENT,
        component: () => React.createElement(TextBox, { field: "emotions", label: "Эмоции (по одной на строку)", rows: 4 })
    },
    cursor: { type: OptionType.STRING, description: "Курсор печатной машинки", default: "|" },
    marqueeChars: {
        type: OptionType.SLIDER,
        description: "Ширина окна бегущей строки (символов)",
        markers: [10, 16, 24, 32, 48],
        stepSize: 1,
        default: 24
    },
    rowWidth: {
        type: OptionType.SLIDER,
        description: "Ширина полоски для сканера, эквалайзера и звёзд",
        markers: [4, 6, 8, 10, 12],
        stepSize: 1,
        default: 8
    },
    customFrames: { type: OptionType.STRING, description: "", default: "(•‿•) привет ❤️\n\n(•o•) привет 💖\n\n(•‿•) привет ❤️", hidden: true },
    customFramesBox: {
        type: OptionType.COMPONENT,
        component: () => React.createElement(TextBox, { field: "customFrames", label: "Свои кадры (разделяй кадры пустой строкой)", rows: 6 })
    },

    // ---------- ВОСПРОИЗВЕДЕНИЕ ----------
    h_play: heading("Воспроизведение (и для биографии, и для живой строки)"),
    loopMode: {
        type: OptionType.SELECT,
        description: "Как проигрывать кадры",
        options: [
            { label: "По кругу", value: "loop", default: true },
            { label: "Туда-обратно", value: "pingpong" },
            { label: "В случайном порядке", value: "random" },
            { label: "Один раз и остановиться на последнем", value: "once" }
        ]
    },
    reverse: { type: OptionType.BOOLEAN, description: "Играть в обратную сторону (бегущая строка поедет вправо)", default: false },
    animSteps: {
        type: OptionType.SLIDER,
        description: "Плавность: сколько кадров в эффекте (проявление, печать, бегущая строка…)",
        markers: [8, 12, 20, 30, 40],
        stepSize: 1,
        default: 20
    },
    holdFrames: {
        type: OptionType.SLIDER,
        description: "Пауза в конце эффекта (кадров)",
        markers: [0, 3, 6, 10, 20],
        stepSize: 1,
        default: 6
    },

    // ---------- ЖИВАЯ СТРОКА ----------
    h_live: heading("Живая строка (активность, как виджет с песней)"),
    liveEnabled: {
        type: OptionType.BOOLEAN,
        description: "Включить живую строку: быстро меняющийся текст в активности. Другие видят её почти в реальном времени",
        default: true
    },
    liveText: { type: OptionType.STRING, description: "", default: "онлайн ❤️\nзаходи в профиль", hidden: true },
    liveTextBox: {
        type: OptionType.COMPONENT,
        component: () => React.createElement(TextBox, { field: "liveText", label: "Текст живой строки: 1-я и 2-я строка активности", rows: 3 })
    },
    liveStyle: {
        type: OptionType.SELECT,
        description: "Анимация живой строки",
        options: [
            { label: "Волна эмодзи рядом с текстом", value: "wave", default: true },
            { label: "Бегущая строка", value: "marquee" },
            { label: "Печатная машинка", value: "typewriter" },
            { label: "Напечатать и стереть", value: "typeerase" },
            { label: "Полоска загрузки с эмодзи", value: "bar" },
            { label: "Прыгающий эмодзи (сканер)", value: "bounce" },
            { label: "Эквалайзер", value: "equalizer" },
            { label: "Мерцающие звёзды", value: "twinkle" },
            { label: "Смена шрифтов", value: "fancy" },
            { label: "Часы и дата", value: "clock" },
            { label: "Свои кадры (из поля «Свои кадры»)", value: "frames" }
        ]
    },
    liveEmojis: { type: OptionType.STRING, description: "Эмодзи живой строки (через пробел, можно :имя:)", default: "✨ 💫 ⭐ 🌟 🔥 💖" },
    liveInterval: {
        type: OptionType.SLIDER,
        description: "Как часто менять живую строку, секунды (меньше 4 нельзя: лимит Discord на обновление статуса)",
        markers: [4, 5, 10, 20, 30, 60],
        stepSize: 1,
        default: 5
    },
    liveName: { type: OptionType.STRING, description: "Название активности (заголовок карточки)", default: "Мой статус" },
    liveType: {
        type: OptionType.SELECT,
        description: "Тип активности",
        options: [
            { label: "Слушает", value: 2, default: true },
            { label: "Играет", value: 0 },
            { label: "Смотрит", value: 3 },
            { label: "Участвует", value: 5 }
        ]
    },
    timerMode: {
        type: OptionType.SELECT,
        description: "Таймер (его двигают клиенты зрителей, бесплатно и плавно)",
        options: [
            { label: "Полоска как у песни (лучше всего с типом «Слушает»)", value: "bar", default: true },
            { label: "Идущее время", value: "elapsed" },
            { label: "Без таймера", value: "none" }
        ]
    },
    liveBarSeconds: {
        type: OptionType.SLIDER,
        description: "Длина полоски-таймера, секунды",
        markers: [15, 30, 60, 120, 300],
        stepSize: 5,
        default: 60
    },
    liveBarLen: {
        type: OptionType.SLIDER,
        description: "Длина полоски загрузки (символов)",
        markers: [5, 8, 10, 15, 20],
        stepSize: 1,
        default: 10
    },
    liveWindow: {
        type: OptionType.SLIDER,
        description: "Ширина окна бегущей строки живой строки (символов)",
        markers: [12, 18, 24, 32, 40],
        stepSize: 1,
        default: 24
    },
    liveAppId: { type: OptionType.STRING, description: "ID приложения (необязательно, оставь пустым)", default: "" },

    // ---------- СТАТУСЫ ----------
    h_status: heading("Поведение по статусам"),
    idleBehavior: {
        type: OptionType.SELECT,
        description: "Когда статус «Не активен»",
        options: [
            { label: "Продолжать анимацию", value: "normal", default: true },
            { label: "Заморозить на текущем кадре", value: "pause" },
            { label: "Показать статичный текст (как оффлайн)", value: "static" }
        ]
    },
    dndBehavior: {
        type: OptionType.SELECT,
        description: "Когда статус «Не беспокоить»",
        options: [
            { label: "Продолжать анимацию", value: "normal", default: true },
            { label: "Заморозить на текущем кадре", value: "pause" },
            { label: "Показать статичный текст (как оффлайн)", value: "static" }
        ]
    },

    // ---------- СКОРОСТЬ И СЕРВЕР ----------
    h_speed: heading("Скорость и сохранение"),
    localPreview: { type: OptionType.BOOLEAN, description: "Плавная анимация у тебя локально (остальные её не видят)", default: true },
    frameMs: {
        type: OptionType.SLIDER,
        description: "Скорость локальной анимации, мс на кадр (100 = 10 кадров/сек)",
        markers: [50, 100, 200, 500, 1000],
        stepSize: 50,
        default: 100
    },
    syncToServer: { type: OptionType.BOOLEAN, description: "Сохранять кадры в настоящую биографию (чтобы видели другие)", default: true },
    interval: {
        type: OptionType.SLIDER,
        description: "Как часто сохранять биографию на сервер, секунды. Меньше 10 — Discord, скорее всего, начнёт ограничивать",
        markers: [5, 10, 30, 60, 120, 300],
        stepSize: 5,
        default: 15
    },
    longBio: { type: OptionType.BOOLEAN, description: "Лимит 400 символов (только с Nitro), иначе 190", default: false },
    pauseWhenUnfocused: { type: OptionType.BOOLEAN, description: "Не сохранять биографию, когда окно Discord не в фокусе", default: false },
    restoreOnStop: { type: OptionType.BOOLEAN, description: "Вернуть старую биографию при выключении плагина", default: true },
    savedOriginal: { type: OptionType.STRING, description: "", default: "", hidden: true },
    hasSaved: { type: OptionType.BOOLEAN, description: "", default: false, hidden: true }
});

// ======================= УТИЛИТЫ =======================

const mod = (n: number, m: number) => ((n % m) + m) % m;
const notified = new Set<string>();

function notifyOnce(body: string) {
    if (notified.has(body)) return;
    notified.add(body);
    showNotification({ title: "BioAnimator", body, noPersist: true });
}

function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** кастомный эмодзи = 1 единица, иначе графема (эмодзи с ZWJ тоже 1) */
function toUnits(str: string): string[] {
    const out: string[] = [];
    let last = 0;
    const plain = (s: string) => { for (const { segment } of segmenter.segment(s)) out.push(segment); };
    for (const m of str.matchAll(CUSTOM_EMOJI)) {
        plain(str.slice(last, m.index));
        out.push(m[0]);
        last = (m.index as number) + m[0].length;
    }
    plain(str.slice(last));
    return out;
}

function buildEmojiMap(): Map<string, string> {
    const map = new Map<string, string>();
    try {
        const guilds = EmojiStore.getGuilds?.() ?? {};
        for (const g of Object.values<any>(guilds)) {
            for (const e of g.emojis ?? []) {
                const key = String(e.name).toLowerCase();
                if (!map.has(key)) map.set(key, e.animated ? `<a:${e.name}:${e.id}>` : `<:${e.name}:${e.id}>`);
            }
        }
    } catch (e) {
        log.warn("Emoji lookup failed", e);
    }
    return map;
}

/** :имя: -> <:имя:id> для эмодзи с твоих серверов */
function resolveShortcodes(str: string): string {
    if (!str.includes(":")) return str;
    let map: Map<string, string> | undefined;
    return str.replace(/(?<!<a?):(\w{2,32}):/g, (m, name: string) => {
        map ??= buildEmojiMap();
        return map.get(name.toLowerCase()) ?? m;
    });
}

function parseEmojis(input: string): string[] {
    return toUnits(resolveShortcodes(input)).filter(u => u.trim() && u !== ",");
}

function parseLines(input: string): string[] {
    return input.split(/\n+/).map(e => e.trim()).filter(Boolean);
}

function clamp(s: string, max: number) {
    if (s.length <= max) return s;
    let out = "";
    for (const u of toUnits(s)) {
        if (out.length + u.length > max) break;
        out += u;
    }
    return out.trimEnd();
}

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

function statusName(): string {
    try {
        const st = PresenceStore.getStatus(UserStore.getCurrentUser().id);
        if (st === "idle") return "отошёл";
        if (st === "dnd") return "не беспокоить";
    } catch { /* ignore */ }
    return "в сети";
}

/** {time} {date} {weekday} {status} */
function applyVars(str: string): string {
    if (!str.includes("{")) return str;
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, "0");
    return str.replace(/\{(time|date|weekday|status)\}/gi, (_, k: string) => {
        switch (k.toLowerCase()) {
            case "time": return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
            case "date": return `${p2(d.getDate())}.${p2(d.getMonth() + 1)}`;
            case "weekday": return WEEKDAYS[d.getDay()];
            default: return statusName();
        }
    });
}

function fancyText(text: string, f: { up: number; low: number; dig?: number; }) {
    return toUnits(text).map(u => {
        if (u.length !== 1) return u;
        const c = u.charCodeAt(0);
        if (c >= 65 && c <= 90) return String.fromCodePoint(f.up + c - 65);
        if (c >= 97 && c <= 122) return String.fromCodePoint(f.low + c - 97);
        if (f.dig && c >= 48 && c <= 57) return String.fromCodePoint(f.dig + c - 48);
        return u;
    }).join("");
}

function typeSteps(units: string[], steps: number): string[] {
    const out: string[] = [];
    const step = Math.max(1, Math.ceil(units.length / Math.max(4, steps)));
    for (let k = step; k < units.length; k += step) out.push(units.slice(0, k).join(""));
    return out;
}

function pingPongIdx(n: number): number[] {
    const a = Array.from({ length: n }, (_, i) => i);
    return n > 2 ? a.concat(a.slice(1, -1).reverse()) : a;
}

function eqRows(width: number, count: number, seed = 7): string[] {
    const r = rng(seed);
    const h = Array.from({ length: width }, () => Math.floor(r() * 8));
    const rows: string[] = [];
    for (let f = 0; f < count; f++) {
        for (let i = 0; i < width; i++) h[i] = Math.max(0, Math.min(7, h[i] + Math.round((r() - 0.5) * 5)));
        rows.push(h.map(v => EQ_CHARS[v]).join(""));
    }
    return rows;
}

function twinkleRows(width: number, count: number, pool: string[], filler: string, seed = 11): string[] {
    const r = rng(seed);
    return Array.from({ length: count }, () =>
        Array.from({ length: width }, () => (r() < 0.4 ? pool[Math.floor(r() * pool.length)] : filler)).join("")
    );
}

function keycaps(str: string) {
    return [...str].map(ch => (/\d/.test(ch) ? `${ch}\uFE0F\u20E3` : ch)).join("");
}

// ======================= ГЕНЕРАЦИЯ КАДРОВ БИОГРАФИИ =======================

function getPool(): string[] {
    const s = settings.store;
    if (s.palette === "custom") {
        const p = parseEmojis(s.pixelEmojis);
        return p.length ? p : PALETTES.rainbow_hearts;
    }
    return PALETTES[s.palette] ?? PALETTES.rainbow_hearts;
}

function withText(art: string, text: string): string {
    const s = settings.store;
    if (!text || s.textPosition === "none") return art;
    const gap = "\n".repeat(1 + s.gapLines);
    return s.textPosition === "above" ? text + gap + art : art + gap + text;
}

function textToBits(text: string): string[] {
    const rows = ["", "", "", "", ""];
    let first = true;
    for (const ch of text.toUpperCase()) {
        const gl = GLYPHS[ALIAS[ch] ?? ch];
        if (!gl) continue;
        const w = Math.max(...gl.map(r => r.length));
        for (let r = 0; r < 5; r++) {
            if (!first) rows[r] += "0";
            rows[r] += gl[r].padEnd(w, ".").replace(/#/g, "1").replace(/\./g, "0");
        }
        first = false;
    }
    return rows;
}

function drawArt(art: string[], on: string, off: string) {
    return art.map(r => [...r].map(ch => (ch === "#" ? on : off)).join("")).join("\n");
}

function padArt(art: string[], w: number, h: number) {
    const aw = art[0].length;
    const top = Math.floor((h - art.length) / 2);
    const left = Math.floor((w - aw) / 2);
    return Array.from({ length: h }, (_, r) => {
        const row = art[r - top] ?? ".".repeat(aw);
        return ".".repeat(left) + row + ".".repeat(w - aw - left);
    });
}

function heartFrames(text: string): string[] {
    const pool = getPool();
    const off = settings.store.offCell || "⬛";
    const small = padArt(HEART_SMALL, 7, 6);
    let count = Math.min(12, Math.max(4, pool.length));
    if (count % 2) count++;
    return Array.from({ length: count }, (_, i) =>
        withText(drawArt(i % 2 ? small : HEART_BIG, pool[i % pool.length], off), text)
    );
}

function pixelFrames(max: number, text: string): string[] | null {
    const s = settings.store;
    const pool = getPool();
    const n = pool.length;
    const off = s.offCell || "⬛";
    const isText = s.pixelSource === "text";

    let bits: string[];
    let reserve = 0;
    if (isText) {
        bits = textToBits(applyVars(s.text.replace(/\s+/g, " ").trim()));
        if (!bits[0].length) {
            notifyOnce("В тексте нет символов, которые можно нарисовать (буквы, цифры, ! ? . , : - +)");
            return null;
        }
    } else {
        bits = (ARTS[s.pixelSource] ?? ARTS.heart).map(r => r.replace(/#/g, "1").replace(/\./g, "0"));
        if (text && s.textPosition !== "none") reserve = text.length + 1 + s.gapLines;
    }

    const H = bits.length;
    const total = bits[0].length;
    const cellLen = Math.max(off.length, ...pool.map(p => p.length));
    const maxCols = Math.floor((max - reserve - (H - 1)) / (H * cellLen));
    if (maxCols < 4) {
        notifyOnce("Рисунок не помещается в лимит (кастомные эмодзи слишком длинные или слишком много текста). Использую простую анимацию");
        return null;
    }

    let effect = s.pixelEffect;
    if (total > maxCols && effect !== "scroll") {
        notifyOnce("Слово не помещается в лимит — включена бегущая строка");
        effect = "scroll";
    }

    const render = (from: number, cols: number, cellFor: (abs: number, row: number) => string | null) => {
        const lines: string[] = [];
        for (let r = 0; r < H; r++) {
            let line = "";
            for (let c = 0; c < cols; c++) {
                const abs = from + c;
                const on = abs >= 0 && abs < total && bits[r][abs] === "1";
                line += (on ? cellFor(abs, r) : null) ?? off;
            }
            lines.push(line);
        }
        return lines.join("\n");
    };

    const frames: string[] = [];
    const steps = s.animSteps;
    const hold = s.holdFrames;
    const full = (cf: (c: number, r: number) => string | null) => render(0, total, cf);
    const holdLast = () => {
        const last = frames[frames.length - 1];
        for (let i = 0; i < hold; i++) frames.push(last);
    };
    const waves = (cnt: number) => {
        for (let i = 0; i < cnt; i++) frames.push(full(c => pool[mod(c + i, n)]));
    };
    const r = rng(1337);
    const pick = () => pool[Math.floor(r() * n)];

    switch (effect) {
        case "pulse":
            pool.slice(0, 12).forEach(e => frames.push(full(() => e)));
            break;
        case "vwave":
            for (let i = 0; i < Math.min(n, 12); i++) frames.push(full((_c, row) => pool[mod(row + i, n)]));
            break;
        case "diagonal":
            for (let i = 0; i < Math.min(n, 12); i++) frames.push(full((c, row) => pool[mod(c + row + i, n)]));
            break;
        case "blink": {
            const empty = render(0, total, () => null);
            for (let i = 0; i < Math.min(n, 6); i++) frames.push(full(() => pool[i]), empty);
            break;
        }
        case "reveal": {
            const step = Math.max(1, Math.ceil(total / Math.max(4, steps)));
            for (let c = step; c < total + step; c += step) {
                frames.push(full((col, _row) => (col < c ? pool[mod(col, n)] : null)));
            }
            holdLast();
            waves(Math.min(n, 8));
            break;
        }
        case "reveal_up":
            for (let k = 1; k <= H; k++) frames.push(full((c, row) => (row >= H - k ? pool[mod(c, n)] : null)));
            holdLast();
            waves(Math.min(n, 8));
            break;
        case "scroll": {
            const W = Math.min(Math.max(4, s.windowCols), maxCols);
            for (let sh = -W; sh <= total; sh++) {
                frames.push(render(sh, W, abs => pool[mod(abs, n)]));
            }
            break;
        }
        case "slide_in": {
            const step = Math.max(1, Math.ceil(total / Math.max(4, steps)));
            for (let o = total; o > 0; o -= step) frames.push(render(-o, total, abs => pool[mod(abs, n)]));
            frames.push(full(c => pool[mod(c, n)]));
            holdLast();
            waves(Math.min(n, 8));
            break;
        }
        case "sparkle":
            for (let f = 0; f < 12; f++) frames.push(full(() => pick()));
            break;
        case "glitch":
            for (let f = 0; f < 12; f++) {
                const dirty = f % 3 !== 0;
                frames.push(full(c => (dirty && r() < 0.22 ? null : dirty && r() < 0.3 ? pick() : pool[mod(c + f, n)])));
            }
            break;
        case "rain": {
            const maxDelay = Math.max(2, Math.floor(steps / 2));
            const delay = Array.from({ length: total }, () => Math.floor(r() * maxDelay));
            for (let t = 0; t <= maxDelay + H; t++) {
                frames.push(full((c, row) => (t - delay[c] >= row ? pool[mod(c, n)] : null)));
            }
            holdLast();
            waves(Math.min(n, 8));
            break;
        }
        case "fill": {
            const cells: [number, number][] = [];
            for (let row = 0; row < H; row++) for (let c = 0; c < total; c++) if (bits[row][c] === "1") cells.push([c, row]);
            for (let i = cells.length - 1; i > 0; i--) {
                const j = Math.floor(r() * (i + 1));
                [cells[i], cells[j]] = [cells[j], cells[i]];
            }
            const step = Math.max(1, Math.ceil(cells.length / Math.max(4, steps)));
            const shown = new Set<string>();
            for (let i = 0; i < cells.length; i++) {
                shown.add(cells[i][0] + "," + cells[i][1]);
                if ((i + 1) % step === 0 || i === cells.length - 1) {
                    frames.push(full((c, row) => (shown.has(c + "," + row) ? pool[mod(c, n)] : null)));
                }
            }
            holdLast();
            waves(Math.min(n, 8));
            break;
        }
        case "wave":
        default:
            waves(Math.min(n, 12));
    }

    return isText ? frames : frames.map(f => withText(f, text));
}

function playback<T>(arr: T[]): T[] {
    let out = arr;
    if (settings.store.reverse) out = [...out].reverse();
    if (settings.store.loopMode === "pingpong" && out.length > 2) out = out.concat(out.slice(1, -1).reverse());
    return out;
}

function nextIdx(i: number, n: number): number {
    const m = settings.store.loopMode;
    if (m === "random" && n > 1) {
        let k: number;
        do { k = Math.floor(Math.random() * n); } while (k === i);
        return k;
    }
    if (m === "once") return Math.min(i + 1, n - 1);
    return (i + 1) % n;
}

function buildFrames(): string[] {
    const s = settings.store;
    const max = s.longBio ? 400 : 190;
    const body = applyVars(resolveShortcodes(s.text.trim()));
    const text = body ? resolveShortcodes(s.prefix) + body + resolveShortcodes(s.suffix) : "";
    const steps = s.animSteps;
    const hold = s.holdFrames;
    const off = s.offCell || "⬛";
    let frames: string[] | null = null;

    const holdLast = (arr: string[]) => {
        const last = arr[arr.length - 1];
        for (let i = 0; i < hold; i++) arr.push(last);
    };

    if (s.style === "pixel") frames = pixelFrames(max, text);

    if (!frames) {
        switch (s.style) {
            case "heart":
                frames = heartFrames(text);
                break;

            case "typewriter": {
                const parts = typeSteps(toUnits(text), steps).map(p => p + s.cursor);
                const pool = parseEmojis(s.emojis);
                frames = [...parts, text];
                holdLast(frames);
                (pool.length ? pool : [""]).forEach(e => frames!.push(`${text} ${e}`.trim()));
                break;
            }

            case "typeerase": {
                const parts = typeSteps(toUnits(text), steps);
                frames = [...parts.map(p => p + s.cursor), text];
                holdLast(frames);
                frames.push(...[...parts].reverse().map(p => p + s.cursor), s.cursor);
                break;
            }

            case "marquee": {
                const units = toUnits(text.replace(/\n/g, " ") + "   ✦   ");
                const step = Math.max(1, Math.ceil(units.length / Math.max(4, steps)));
                const win = Math.max(6, s.marqueeChars);
                frames = [];
                for (let i = 0; i < units.length; i += step) {
                    const rot = units.slice(i).concat(units.slice(0, i));
                    frames.push(rot.concat(rot, rot).slice(0, win).join(""));
                }
                break;
            }

            case "bounce": {
                const pool = getPool();
                const N = Math.max(3, s.rowWidth);
                frames = pingPongIdx(N).map((pos, k) =>
                    Array.from({ length: N }, (_, c) => (c === pos ? pool[mod(k, pool.length)] : off)).join("") + (text ? "\n" + text : "")
                );
                break;
            }

            case "equalizer": {
                const pool = getPool();
                frames = eqRows(Math.max(6, s.rowWidth * 2), 12).map((row, k) => {
                    const e = pool[mod(k, pool.length)];
                    return `${e} ${row} ${e}` + (text ? "\n" + text : "");
                });
                break;
            }

            case "twinkle": {
                const pool = getPool();
                const N = Math.max(4, s.rowWidth);
                const top = twinkleRows(N, 12, pool, "·", 11);
                const bottom = twinkleRows(N, 12, pool, "·", 29);
                frames = top.map((t, i) => `${t}\n${text}\n${bottom[i]}`);
                break;
            }

            case "fancy": {
                frames = [text, ...FONTS.map(f => fancyText(text, f))];
                break;
            }

            case "clock": {
                const d = new Date();
                const p2 = (x: number) => String(x).padStart(2, "0");
                const hh = keycaps(p2(d.getHours()));
                const mm = keycaps(p2(d.getMinutes()));
                frames = [":", " "].map(sep => `${hh}${sep}${mm}` + (text ? "\n" + text : ""));
                break;
            }

            case "frames": {
                frames = s.customFrames.split(/\n\s*\n/).map(f => applyVars(resolveShortcodes(f.trim()))).filter(Boolean);
                break;
            }

            case "cycle":
            default: {
                const em = parseEmojis(s.emojis);
                const emo = parseLines(s.emotions);
                const pool = s.cycleSource === "emojis" ? em : s.cycleSource === "emotions" ? emo : [...em, ...emo];
                frames = (pool.length ? pool : [""]).map(e => `${e} ${text} ${e}`.trim());
            }
        }
    }

    return playback(frames ?? []).map(f => clamp(f.trim(), max)).filter(Boolean);
}

function settingsSignature() {
    const s = settings.store;
    const hasVars = /\{(time|date|weekday|status)\}/i.test(s.text + s.prefix + s.suffix + s.customFrames) || s.style === "clock";
    return JSON.stringify([
        s.text, s.prefix, s.suffix, s.style, s.pixelSource, s.pixelEffect, s.palette, s.pixelEmojis, s.offCell,
        s.textPosition, s.gapLines, s.windowCols, s.cycleSource, s.emojis, s.emotions, s.customFrames,
        s.cursor, s.marqueeChars, s.rowWidth, s.loopMode, s.reverse, s.animSteps, s.holdFrames, s.longBio,
        hasVars ? Math.floor(Date.now() / 60000) : 0
    ]);
}

// ======================= СОСТОЯНИЕ =======================

type StatusMode = "normal" | "static" | "pause";

let running = false;
let clockTimer: ReturnType<typeof setTimeout> | undefined;
let syncTimer: ReturnType<typeof setTimeout> | undefined;
let liveTimer: ReturnType<typeof setTimeout> | undefined;
let frames: string[] = [];
let signature = "";
let frameIdx = -1;
let currentFrame = "";
let lastSent = "";
let errors = 0;
let warned429 = false;
let prevMode: StatusMode = "normal";
let syncBusy = false;

function ensureFrames() {
    const sig = settingsSignature();
    if (sig === signature && frames.length) return;
    signature = sig;
    frames = buildFrames();
    frameIdx = frames.length ? Math.min(frameIdx, frames.length - 1) : -1;
}

function advance(): boolean {
    if (!frames.length) return false;
    frameIdx = nextIdx(frameIdx, frames.length);
    const next = frames[frameIdx];
    const changed = next !== currentFrame;
    currentFrame = next;
    return changed;
}

function emitStoreChange() {
    try { (UserProfileStore as any).emitChange?.(); } catch { /* ignore */ }
}

function getMode(): StatusMode {
    try {
        const st = PresenceStore.getStatus(UserStore.getCurrentUser().id);
        if (st === "offline" || st === "invisible") return "static";
        if (st === "idle") return settings.store.idleBehavior as StatusMode;
        if (st === "dnd") return settings.store.dndBehavior as StatusMode;
    } catch { /* ignore */ }
    return "normal";
}

/** один статичный текст для оффлайна */
function offlineBio(): string {
    const s = settings.store;
    const max = s.longBio ? 400 : 190;
    return clamp(resolveShortcodes(applyVars(s.offlineText.trim() || s.savedOriginal || "")).trim(), max);
}

// ======================= ЛОКАЛЬНАЯ ПОДМЕНА (видишь только ты) =======================

let overrideInstalled = false;
let hadOwnGetter = false;
let origGetter: any;
let cache: { src: any; bio: string; out: any; } | null = null;

function installOverride() {
    try {
        const store: any = UserProfileStore;
        hadOwnGetter = Object.prototype.hasOwnProperty.call(store, "getUserProfile");
        origGetter = store.getUserProfile;
        store.getUserProfile = function (this: any, id: string, ...rest: any[]) {
            const p = origGetter.call(this, id, ...rest);
            try {
                if (!p || !settings.store.localPreview || !currentFrame) return p;
                if (id !== UserStore.getCurrentUser()?.id) return p;
                if (cache && cache.src === p && cache.bio === currentFrame) return cache.out;
                const out = Object.assign(Object.create(Object.getPrototypeOf(p)), p, { bio: currentFrame });
                cache = { src: p, bio: currentFrame, out };
                return out;
            } catch {
                return p;
            }
        };
        overrideInstalled = true;
    } catch (e) {
        log.warn("Local preview unavailable", e);
    }
}

function removeOverride() {
    if (!overrideInstalled) return;
    try {
        const store: any = UserProfileStore;
        if (hadOwnGetter) store.getUserProfile = origGetter;
        else delete store.getUserProfile;
    } catch { /* ignore */ }
    overrideInstalled = false;
    cache = null;
}

// ======================= СМЕНА РЕЖИМА СТАТУСА =======================

function onModeChange(mode: StatusMode) {
    const prev = prevMode;
    prevMode = mode;

    if (mode === "static") {
        currentFrame = offlineBio();
        emitStoreChange();
        clearActivity();
    } else if (mode === "normal" && prev === "static") {
        signature = "";
        frameIdx = -1;
        currentFrame = "";
        liveSig = "";
        liveIdx = -1;
        liveStart = Date.now();
    }

    if (mode !== "pause") {
        if (syncTimer) clearTimeout(syncTimer);
        syncTimer = setTimeout(syncTick, 300);
    }
}

// ======================= БЫСТРЫЕ ЧАСЫ (локально) =======================

function clockTick() {
    if (!running) return;
    let wait = 500;
    try {
        const mode = getMode();
        if (mode !== prevMode) onModeChange(mode);
        if (mode === "normal" && settings.store.localPreview) {
            ensureFrames();
            if (advance()) emitStoreChange();
            wait = Math.max(50, settings.store.frameMs);
        }
    } catch (e) {
        log.warn("clock error", e);
    }
    clockTimer = setTimeout(clockTick, wait);
}

// ======================= СИНХРОНИЗАЦИЯ БИОГРАФИИ =======================

function sendBio(bio: string) {
    return RestAPI.patch({ url: "/users/@me/profile", body: { bio } });
}

function currentBio(): string {
    const me = UserStore.getCurrentUser();
    return (UserProfileStore as any).getUserProfile?.(me.id)?.bio ?? "";
}

async function syncTick() {
    if (!running) return;
    if (syncBusy) {
        syncTimer = setTimeout(syncTick, 1000);
        return;
    }
    syncBusy = true;

    let delay = Math.max(MIN_INTERVAL, settings.store.interval) * 1000;
    let fatal = false;

    try {
        const mode = getMode();
        const skip = !settings.store.syncToServer
            || mode === "pause"
            || (mode === "normal" && settings.store.pauseWhenUnfocused && !document.hasFocus());

        if (!skip) {
            let bio: string;
            if (mode === "static") {
                bio = offlineBio();
            } else {
                ensureFrames();
                if (!settings.store.localPreview || !currentFrame) advance();
                bio = currentFrame;
            }
            if ((bio || mode === "static") && bio !== lastSent) {
                await sendBio(bio);
                lastSent = bio;
            }
            errors = 0;
        }
    } catch (e: any) {
        if (e?.status === 429) {
            const retry = Number(e?.body?.retry_after ?? 30);
            delay = Math.max(delay * 2, (retry + 5) * 1000);
            if (!warned429) {
                warned429 = true;
                notifyOnce("Discord ограничил частоту запросов. Интервал увеличен автоматически, а лучше поставь побольше в настройках.");
            }
        } else if (++errors >= MAX_ERRORS) {
            fatal = true;
            notifyOnce("Слишком много ошибок подряд, сохранение на сервер остановлено. Выключи и включи плагин.");
            log.error("Sync stopped after repeated errors", e);
        } else {
            log.warn("Failed to update bio", e);
        }
    }

    syncBusy = false;
    if (running && !fatal) syncTimer = setTimeout(syncTick, delay);
}

// ======================= ЖИВАЯ СТРОКА (активность) =======================

const ACTIVITY_SOCKET = "BioAnimator";

let liveFrames: [string, string][] = [];
let liveSig = "";
let liveIdx = -1;
let liveShown = false;
let liveStart = 0;
let barStart = 0;
let barEnd = 0;

function liveSignature() {
    const s = settings.store;
    const hasVars = /\{(time|date|weekday|status)\}/i.test(s.liveText + s.customFrames) || s.liveStyle === "clock";
    return JSON.stringify([
        s.liveText, s.liveStyle, s.liveEmojis, s.customFrames, s.palette, s.pixelEmojis, s.offCell,
        s.cursor, s.rowWidth, s.liveBarLen, s.liveWindow, s.animSteps, s.holdFrames, s.loopMode, s.reverse,
        hasVars ? Math.floor(Date.now() / 60000) : 0
    ]);
}

function buildLiveFrames(): [string, string][] {
    const s = settings.store;
    const lines = applyVars(resolveShortcodes(s.liveText)).split("\n").map(l => l.trim()).filter(Boolean);
    const line1 = lines[0] ?? "";
    const line2 = lines[1] ?? "";
    let pool = parseEmojis(s.liveEmojis);
    if (!pool.length) pool = ["✨"];
    const n = pool.length;
    const steps = s.animSteps;
    const hold = s.holdFrames;
    const out: [string, string][] = [];
    const join = (a: string, b: string) => [a, b].filter(Boolean).join(" ");
    const holdLast = () => {
        const last = out[out.length - 1];
        for (let i = 0; i < hold; i++) out.push(last);
    };

    switch (s.liveStyle) {
        case "marquee": {
            const units = toUnits(line1 + "   ✦   ");
            const step = Math.max(1, Math.ceil(units.length / Math.max(4, steps)));
            const win = Math.max(8, s.liveWindow);
            let k = 0;
            for (let i = 0; i < units.length; i += step, k++) {
                const rot = units.slice(i).concat(units.slice(0, i));
                out.push([rot.concat(rot, rot).slice(0, win).join(""), join(line2, pool[mod(k, n)])]);
            }
            break;
        }
        case "typewriter": {
            for (const p of typeSteps(toUnits(line1), steps)) out.push([p + s.cursor, ""]);
            out.push([line1, ""]);
            for (const p of typeSteps(toUnits(line2), steps)) out.push([line1, p + s.cursor]);
            out.push([line1, line2]);
            holdLast();
            pool.forEach(e => out.push([line1, join(line2, e)]));
            break;
        }
        case "typeerase": {
            const p1 = typeSteps(toUnits(line1), steps);
            const p2 = typeSteps(toUnits(line2), steps);
            for (const p of p1) out.push([p + s.cursor, ""]);
            out.push([line1, ""]);
            for (const p of p2) out.push([line1, p + s.cursor]);
            out.push([line1, line2]);
            holdLast();
            for (const p of [...p2].reverse()) out.push([line1, p + s.cursor]);
            out.push([line1, s.cursor]);
            for (const p of [...p1].reverse()) out.push([p + s.cursor, ""]);
            break;
        }
        case "bar": {
            const len = Math.max(3, s.liveBarLen);
            for (let k = 0; k <= len; k++) {
                const bar = "▰".repeat(k) + "▱".repeat(len - k);
                out.push([line1, join(`${bar} ${pool[mod(k, n)]}`, line2)]);
            }
            break;
        }
        case "bounce": {
            const N = Math.max(4, s.rowWidth * 2);
            pingPongIdx(N).forEach((pos, k) => {
                const row = Array.from({ length: N }, (_, c) => (c === pos ? pool[mod(k, n)] : "·")).join("");
                out.push([line1, join(line2, row)]);
            });
            break;
        }
        case "equalizer":
            eqRows(Math.max(6, s.rowWidth * 2), 12).forEach(row => out.push([line1, join(row, line2)]));
            break;
        case "twinkle":
            twinkleRows(Math.max(6, s.rowWidth * 2), 12, pool, "·").forEach(row => out.push([line1, join(row, line2)]));
            break;
        case "fancy":
            [null, ...FONTS].forEach(f => out.push([f ? fancyText(line1, f) : line1, f ? fancyText(line2, f) : line2]));
            break;
        case "clock": {
            const info = applyVars("{time} · {date} {weekday}");
            out.push([line1, `🕒 ${info}`], [line1, `🕑 ${info}`]);
            break;
        }
        case "frames": {
            for (const block of s.customFrames.split(/\n\s*\n/)) {
                const ls = applyVars(resolveShortcodes(block)).split("\n").map(l => l.trim()).filter(Boolean);
                if (ls.length) out.push([ls[0], ls[1] ?? ""]);
            }
            break;
        }
        case "wave":
        default:
            for (let i = 0; i < Math.min(n, 12); i++) {
                const row = Array.from({ length: 8 }, (_, k) => pool[mod(k + i, n)]).join("");
                out.push([line1, join(row, line2)]);
            }
    }
    return playback(out);
}

function liveStr(x: string): string | undefined {
    const t = clamp(x.trim(), 128);
    return t.length >= 2 ? t : undefined;
}

function setActivity(details: string, state: string) {
    const s = settings.store;
    const now = Date.now();
    let timestamps: any;

    if (s.timerMode === "elapsed") {
        if (!liveStart) liveStart = now;
        timestamps = { start: liveStart };
    } else if (s.timerMode === "bar") {
        if (!barEnd || now >= barEnd - 3000) {
            barStart = now;
            barEnd = now + Math.max(15, s.liveBarSeconds) * 1000;
        }
        timestamps = { start: barStart, end: barEnd };
    }

    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        activity: {
            application_id: s.liveAppId || "0",
            name: clamp((s.liveName || "Status").trim(), 128) || "Status",
            type: Number(s.liveType),
            details: liveStr(details),
            state: liveStr(state),
            timestamps,
            flags: 1
        },
        socketId: ACTIVITY_SOCKET
    });
    liveShown = true;
}

function clearActivity() {
    if (!liveShown) return;
    liveShown = false;
    barEnd = 0;
    try {
        FluxDispatcher.dispatch({ type: "LOCAL_ACTIVITY_UPDATE", activity: null, socketId: ACTIVITY_SOCKET });
    } catch (e) {
        log.warn("Failed to clear activity", e);
    }
}

function liveTick() {
    if (!running) return;
    const delay = Math.max(4, settings.store.liveInterval) * 1000;
    try {
        const mode = getMode();
        if (!settings.store.liveEnabled || mode === "static") {
            clearActivity();
        } else if (mode === "normal") {
            const sig = liveSignature();
            if (sig !== liveSig || !liveFrames.length) {
                liveSig = sig;
                liveFrames = buildLiveFrames();
                liveIdx = liveFrames.length ? Math.min(liveIdx, liveFrames.length - 1) : -1;
            }
            if (liveFrames.length) {
                liveIdx = nextIdx(liveIdx, liveFrames.length);
                const [d, st] = liveFrames[liveIdx];
                setActivity(d, st);
            }
        }
    } catch (e) {
        log.warn("live error", e);
    }
    liveTimer = setTimeout(liveTick, delay);
}

// Если Discord закрывают — пробуем (без гарантии) поставить статичный текст
function onUnload() {
    try {
        if (settings.store.syncToServer) sendBio(offlineBio());
    } catch { /* ignore */ }
}

export default definePlugin({
    name: "BioAnimator",
    description: "Анимированная биография (12 анимаций, рисунки из эмодзи) + живая строка в активности. В оффлайне — статичный текст",
    authors: [{ name: "me", id: 0n }],
    settings,

    start() {
        if (!settings.store.hasSaved) {
            settings.store.savedOriginal = currentBio();
            settings.store.hasSaved = true;
        }
        running = true;
        errors = 0;
        warned429 = false;
        signature = "";
        frameIdx = -1;
        currentFrame = "";
        lastSent = "";
        prevMode = "normal";
        syncBusy = false;
        liveSig = "";
        liveIdx = -1;
        liveStart = Date.now();
        barEnd = 0;
        notified.clear();

        installOverride();
        window.addEventListener("beforeunload", onUnload);
        clockTimer = setTimeout(clockTick, 200);
        syncTimer = setTimeout(syncTick, 3000);
        liveTimer = setTimeout(liveTick, 1500);
    },

    stop() {
        running = false;
        if (clockTimer) clearTimeout(clockTimer);
        if (syncTimer) clearTimeout(syncTimer);
        if (liveTimer) clearTimeout(liveTimer);
        window.removeEventListener("beforeunload", onUnload);
        clearActivity();
        removeOverride();
        emitStoreChange();

        if (settings.store.syncToServer && settings.store.restoreOnStop && settings.store.hasSaved) {
            sendBio(settings.store.savedOriginal).catch(e => log.warn("Failed to restore bio", e));
        }
        settings.store.hasSaved = false;
    }
});