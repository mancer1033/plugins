/*
 * HoverAnimations — userplugin для Equicord
 *
 * Установка: положи папку `hoverAnimations` в `src/userplugins/`,
 * затем `pnpm build` и `pnpm inject` (или просто пересобери и перезапусти Discord).
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher, SelectedChannelStore, UserStore } from "@webpack/common";

import { CLICK_LIST, CLICK_PERF_LIST, type ClickSettings, refreshClickEffects, startClickEffects, stopClickEffects } from "./clickEffects";
import { PARTICLE_LIST, type ParticleSettings, refreshParticles, startParticles, stopParticles } from "./particles";

const STYLE_ID = "ha-hover-animations-style";

// ───────────────────────────── селекторы ─────────────────────────────

const TARGETS = {
    // весь элемент сервера
    // «ячейка» сервера (иконка + маска-рамка + значки). Размечается из JS (tagCells), поэтому не зависит от
    // названий классов Discord. Сама ячейка стоит на месте, двигается всё внутри неё, кроме «пилюли».
    servers: ["[data-ha-cell]"],
    // участники в голосовых каналах (в списке каналов слева)
    voice: ['[class*="voiceUser_"]', '[data-list-item-id^="voice-users"]'],
    friends: ['[class*="peopleListItem"]'], // строки на странице «Друзья»
    dms: ['[data-list-item-id^="private-channels"]'], // друзья, Nitro, магазин, личные сообщения
    channels: ['[data-list-item-id^="channels___"]'],
    members: ['[data-list-item-id^="members"]'],
    settingsTabs: ['[class*="sidebarRegion"] [role="tab"]'],
    buttons: ['[class*="toolbar"] [role="button"]', '[class*="panels_"] button']
};

// самый внешний элемент-аватарка (без вложенных дублей)
const AVATAR = '[class*="avatar_"]:not([class*="avatar_"] [class*="avatar_"])';

// Рамки аватарок (avatar decoration) — отдельный элемент рядом с аватаркой. Если двигать только саму
// аватарку, рамка остаётся на месте и перекрывает её. Поэтому двигаем ближайшую обёртку, внутри которой
// лежат И аватарка, И рамка; а если рамки нет — саму аватарку (но не вложенную в такую обёртку, чтобы не удвоить).
const DECORATED = '[class*="avatarDecoration"]';
const CHAT_AVATARS = [
    `[class*="message_"] :has(> ${DECORATED})`,
    `[class*="message_"] ${AVATAR}:not(:has(> ${DECORATED}), :has(> ${DECORATED}) *)`
];

const PAGE_SELECTOR = 'main[class*="chatContent"], [class*="peopleColumn"]';

// ───────────────────────────── кривые плавности ─────────────────────────────

// Мягкое замедление в конце (easeOutCubic) без «отскока» — движение не выглядит дёрганым.
// Если хочется лёгкую пружинку, замени на "cubic-bezier(.34, 1.25, .64, 1)".
const HOVER_EASE = "cubic-bezier(.33, 1, .68, 1)";
// Для окон/меню: быстрый, но мягкий выезд.
const OPEN_EASE = "cubic-bezier(.22, 1, .36, 1)";

// ───────────────────────────── hover-анимации ─────────────────────────────

// анимации на transition (плавный переход)
const HOVER_TRANSITIONS: Record<string, string> = {
    scale: "transform: scale(calc(1 + 0.12 * var(--ha-i)))",
    lift: "transform: translateY(calc(-3px * var(--ha-i)))",
    slide: "transform: translateX(calc(5px * var(--ha-i)))",
    tilt: "transform: rotate(calc(6deg * var(--ha-i)))",
    pop: "transform: translateY(calc(-2px * var(--ha-i))) scale(calc(1 + 0.08 * var(--ha-i)))",
    glow: "filter: brightness(1.15) drop-shadow(0 0 calc(5px * var(--ha-i)) var(--ha-glow))"
};

// анимации на @keyframes (один раз проигрываются при наведении)
const HOVER_KEYFRAMES_CSS = `
@keyframes ha-hover-bounce {
    0%, 100% { transform: translateY(0); }
    40% { transform: translateY(calc(-8px * var(--ha-i))); }
    70% { transform: translateY(calc(-3px * var(--ha-i))); }
}
@keyframes ha-hover-shake {
    0%, 100% { transform: translateX(0); }
    20% { transform: translateX(calc(-4px * var(--ha-i))); }
    40% { transform: translateX(calc(4px * var(--ha-i))); }
    60% { transform: translateX(calc(-3px * var(--ha-i))); }
    80% { transform: translateX(calc(3px * var(--ha-i))); }
}
@keyframes ha-hover-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(calc(1 + 0.15 * var(--ha-i))); }
}
@keyframes ha-hover-wobble {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(calc(-8deg * var(--ha-i))); }
    75% { transform: rotate(calc(8deg * var(--ha-i))); }
}
@keyframes ha-hover-jelly {
    0%, 100% { transform: scale(1, 1); }
    30% { transform: scale(calc(1 + 0.2 * var(--ha-i)), calc(1 - 0.15 * var(--ha-i))); }
    50% { transform: scale(calc(1 - 0.1 * var(--ha-i)), calc(1 + 0.12 * var(--ha-i))); }
    70% { transform: scale(calc(1 + 0.05 * var(--ha-i)), calc(1 - 0.04 * var(--ha-i))); }
}
@keyframes ha-hover-swing {
    0%, 100% { transform: rotate(0); }
    25% { transform: rotate(calc(15deg * var(--ha-i))); }
    50% { transform: rotate(calc(-10deg * var(--ha-i))); }
    75% { transform: rotate(calc(5deg * var(--ha-i))); }
}
@keyframes ha-hover-spin {
    from { transform: rotate(0); }
    to { transform: rotate(360deg); }
}
`;

const HOVER_LIST: [string, string][] = [
    ["scale", "Увеличение"],
    ["lift", "Подъём вверх"],
    ["slide", "Сдвиг вправо"],
    ["tilt", "Наклон"],
    ["pop", "Подскок + увеличение"],
    ["glow", "Свечение"],
    ["bounce", "Прыжок"],
    ["shake", "Тряска"],
    ["pulse", "Пульсация"],
    ["wobble", "Покачивание"],
    ["jelly", "Желе"],
    ["swing", "Маятник"],
    ["spin", "Вращение"]
];

// только для серверов: эффект Dock из macOS — иконки рядом с курсором тоже увеличиваются
const SERVER_HOVER_LIST: [string, string][] = [
    ["dock", "Dock как в macOS (соседние иконки тоже увеличиваются)"],
    ...HOVER_LIST
];

// ───────────────────────────── анимации открытия ─────────────────────────────

const OPEN: Record<string, Keyframe[]> = {
    fade: [{ opacity: 0 }, { opacity: 1 }],
    zoom: [
        { opacity: 0, transform: "scale(0.9)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    slideUp: [
        { opacity: 0, transform: "translateY(24px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    slideDown: [
        { opacity: 0, transform: "translateY(-24px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    slideLeft: [
        { opacity: 0, transform: "translateX(32px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideRight: [
        { opacity: 0, transform: "translateX(-32px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    flip: [
        { opacity: 0, transform: "perspective(800px) rotateX(-20deg)" },
        { opacity: 1, transform: "perspective(800px) rotateX(0)" }
    ],
    // раньше тут был filter: blur(10px) — на целом окне это считается на процессоре каждый кадр и сильно тормозит.
    // Ключ "blur" оставлен, чтобы сохранённые настройки не сломались; вместо размытия — проявление с лёгким приближением.
    blur: [
        { opacity: 0, transform: "scale(1.04)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    bounce: [
        { opacity: 0, transform: "scale(0.7)" },
        { offset: 0.65, opacity: 1, transform: "scale(1.04)" },
        { opacity: 1, transform: "scale(1)" }
    ]
};

const OPEN_LIST: [string, string][] = [
    ["fade", "Плавное появление"],
    ["zoom", "Приближение"],
    ["slideUp", "Снизу вверх"],
    ["slideDown", "Сверху вниз"],
    ["slideLeft", "Справа налево"],
    ["slideRight", "Слева направо"],
    ["flip", "Переворот"],
    ["blur", "Проявление с приближением"],
    ["bounce", "Пружина"]
];

// ───────────────────────────── анимации сообщений ─────────────────────────────
//
// Играются ТОЛЬКО для нового сообщения в открытом сейчас чате (ЛС, группа или сервер), и только пока окно видно.
// Анимируется целиком строка сообщения (аватарка, ник, текст, вложения). Используется transform/opacity —
// это считается на видеокарте и почти не нагружает процессор.

const MESSAGE_ANIMS: Record<string, Keyframe[]> = {
    slideRight: [
        { opacity: 0, transform: "translateX(-36px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideLeft: [
        { opacity: 0, transform: "translateX(36px)" },
        { opacity: 1, transform: "translateX(0)" }
    ],
    slideUp: [
        { opacity: 0, transform: "translateY(18px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    drop: [
        { opacity: 0, transform: "translateY(-18px)" },
        { opacity: 1, transform: "translateY(0)" }
    ],
    fade: [{ opacity: 0 }, { opacity: 1 }],
    zoom: [
        { opacity: 0, transform: "scale(0.92)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    pop: [
        { opacity: 0, transform: "scale(0.85)" },
        { offset: 0.6, opacity: 1, transform: "scale(1.03)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    elastic: [
        { opacity: 0, transform: "translateX(-50px) scaleX(0.92)" },
        { offset: 0.65, opacity: 1, transform: "translateX(6px) scaleX(1.01)" },
        { opacity: 1, transform: "translateX(0) scaleX(1)" }
    ],
    skew: [
        { opacity: 0, transform: "translateX(-40px) skewX(-14deg)" },
        { opacity: 1, transform: "translateX(0) skewX(0deg)" }
    ],
    swing: [
        { opacity: 0, transform: "translateX(-24px) rotate(-3deg)" },
        { opacity: 1, transform: "translateX(0) rotate(0deg)" }
    ],
    flip: [
        { opacity: 0, transform: "perspective(700px) rotateX(-35deg) translateY(10px)" },
        { opacity: 1, transform: "perspective(700px) rotateX(0deg) translateY(0)" }
    ],
    blur: [ // вместо filter: blur (тормозит) — проявление с лёгким приближением
        { opacity: 0, transform: "scale(1.06)" },
        { opacity: 1, transform: "scale(1)" }
    ],
    wipe: [
        { opacity: 0.3, clipPath: "inset(0 100% 0 0)" },
        { opacity: 1, clipPath: "inset(0 0% 0 0)" }
    ]
};

const MESSAGE_LIST: [string, string][] = [
    ["slideRight", "Слева направо"],
    ["slideLeft", "Справа налево"],
    ["slideUp", "Снизу вверх"],
    ["drop", "Сверху вниз"],
    ["fade", "Плавное появление"],
    ["zoom", "Приближение"],
    ["pop", "Пружинка"],
    ["elastic", "Резинка слева направо"],
    ["skew", "Скос слева направо"],
    ["swing", "Покачивание"],
    ["flip", "Переворот"],
    ["blur", "Проявление с приближением"],
    ["wipe", "Раскрытие слева направо"]
];

// ───────────────────────────── настройки ─────────────────────────────

function refresh(): void {
    originsDirty = true;
    needsMeasure = true;
    updateStyle();
    syncDock();
}

const toggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def,
    onChange: refresh
});

const select = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def })),
    onChange: refresh
});

const slider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false,
    onChange: refresh
});

// хелперы для настроек частиц: при изменении перерисовывают только частицы, а не весь плагин
const pToggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def,
    onChange: () => refreshParticles()
});

const pSelect = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def })),
    onChange: () => refreshParticles()
});

const pSlider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false,
    onChange: () => refreshParticles()
});

// хелперы для настроек клика: значения читаются в момент клика, поэтому onChange не нужен
const cToggle = (description: string, def: boolean) => ({
    type: OptionType.BOOLEAN as const,
    description,
    default: def
});

const cSelect = (description: string, list: [string, string][], def: string) => ({
    type: OptionType.SELECT as const,
    description,
    options: list.map(([value, label]) => ({ label, value, default: value === def }))
});

const cSlider = (description: string, markers: number[], def: number) => ({
    type: OptionType.SLIDER as const,
    description,
    markers,
    default: def,
    stickToMarkers: false
});

const settings = definePluginSettings({
    // ── защита от лагов ──
    openLiteBig: cToggle("🛡 Большие окна и страницы используют лёгкое появление без масштаба и сдвига", true),

    // ── эффекты при клике (по умолчанию ВЫКЛЮЧЕНЫ, как в пользовательском конфиге) ──
    clickEnabled: {
        type: OptionType.BOOLEAN as const,
        description: "🖱 Эффекты при клике (частицы в точке нажатия)",
        default: false,
        onChange: () => refreshClickEffects()
    },
    clickPerformance: cSelect("Клик: ограничение нагрузки (экономный режим снижает FPS и число частиц)", CLICK_PERF_LIST, "eco"),
    clickType: cSelect("Клик: эффект", CLICK_LIST, "snow"),
    clickCount: cSlider("Клик: сколько частиц за один клик", [4, 8, 12, 20, 30, 50, 80], 12),
    clickSize: cSlider("Клик: размер частиц (%, 100 = обычный)", [50, 75, 100, 150, 200], 100),
    clickSpeed: cSlider("Клик: сила разлёта (%, 100 = обычная)", [50, 75, 100, 150, 200], 100),
    clickDuration: cSlider("Клик: сколько живут частицы (мс)", [300, 500, 700, 1000, 1500, 2500], 700),
    clickGravity: cSelect("Клик: как движутся частицы", [
        ["down", "Подлетают и падают вниз"],
        ["none", "Разлетаются и тают (без гравитации)"],
        ["up", "Взлетают вверх"]
    ], "down"),
    clickRing: cToggle("Клик: добавить кольцо-волну", false),
    clickColor: {
        type: OptionType.STRING as const,
        description: "Клик: свой цвет частиц, например #ff4d6d (пусто = родные цвета эффекта)",
        default: ""
    },
    clickButton: cSelect("Клик: на какую кнопку мыши реагировать", [
        ["left", "Только левая"],
        ["any", "Любая"]
    ], "left"),
    clickWhere: cSelect("Клик: где показывать", [
        ["all", "По любому месту"],
        ["interactive", "Только по кнопкам, ссылкам и вкладкам"]
    ], "all"),

    // ── наведение ──
    hoverEnabled: toggle("Анимации при наведении", true),
    serverAnimation: select("Анимация для серверов (иконки слева)", SERVER_HOVER_LIST, "dock"),
    dockRange: slider("Dock: радиус увеличения в пикселях", [40, 60, 80, 100, 140, 200], 60),
    dockSmooth: slider("Dock: плавность (1 = резко и отзывчиво, 5 = очень мягко и «тягуче»)", [1, 2, 3, 4, 5], 3),
    listAnimation: select("Анимация для остальных элементов (вкладки, контакты, голосовые, каналы...)", HOVER_LIST, "slide"),
    hoverSpeed: slider("Скорость анимации при наведении (мс)", [100, 150, 200, 250, 300, 400, 600], 220),
    hoverIntensity: slider("Сила анимации (10 = обычная, 20 = вдвое сильнее)", [3, 5, 10, 12, 15, 20, 30], 12),
    glowColor: {
        type: OptionType.STRING as const,
        description: "Цвет свечения (для анимации «Свечение»), например #5865f2",
        default: "#5865f2",
        onChange: refresh
    },

    // ── что анимировать ──
    animateServers: toggle("Анимировать: серверы", true),
    animateFriends: toggle("Анимировать: список друзей на странице «Друзья» (аватарка + ник вместе)", true),
    animateDms: toggle("Анимировать: вкладки слева (друзья, Nitro, магазин) и личные сообщения/контакты", true),
    animateVoice: toggle("Анимировать: участников в голосовых каналах", true),
    animateChannels: toggle("Анимировать: каналы сервера", true),
    animateMembers: toggle("Анимировать: список участников", true),
    animateChatAvatars: toggle("Анимировать: аватарки в сообщениях чата (вместе с рамками)", false),
    animateSettingsTabs: toggle("Анимировать: вкладки в настройках", true),
    animateButtons: toggle("Анимировать: кнопки (панель сверху, панель пользователя)", false),

    // ── серверы ──
    serverSpacing: slider("Доп. расстояние между иконками серверов (px), чтобы увеличенная иконка не упиралась в соседей", [0, 2, 4, 6, 8, 10, 12, 16], 4),

    // ── анимации сообщений (только в открытом чате) ──
    messageEnabled: toggle("Анимации новых сообщений (только в открытом чате: ЛС, группа или сервер)", true),
    messageAnimation: select("Анимация сообщения", MESSAGE_LIST, "slideRight"),
    messageSpeed: slider("Скорость анимации сообщения (мс)", [150, 200, 250, 300, 400, 500], 300),
    messageOwn: toggle("Анимировать и мои сообщения", true),

    // ── анимации открытия ──
    openEnabled: toggle("Анимации при открытии окон", true),
    openAnimation: select("Анимация открытия", OPEN_LIST, "flip"),
    openSpeed: slider("Скорость анимации открытия (мс)", [100, 150, 200, 250, 300, 400, 500, 800], 300),
    openModals: toggle("Открытие: диалоговые окна", true),
    openSettingsWindow: toggle("Открытие: окно настроек", true),
    openPopouts: toggle("Открытие: всплывающие окна (профиль и т.д.)", true),
    openMenus: toggle("Открытие: контекстное меню", true),
    openPages: toggle("Открытие: страницы при переключении (сервер / друзья / ЛС)", true),

    // ── частицы: зимняя обнова (по умолчанию ВЫКЛЮЧЕНЫ) ──
    particlesEnabled: pToggle("❄ Фоновые частицы поверх Discord (по умолчанию выключены)", false),
    particleType: pSelect("Частицы: тип", PARTICLE_LIST, "snow"),
    particleCount: pSlider("Частицы: количество", [20, 40, 80, 120, 200, 300, 500], 80),
    particleSpeed: pSlider("Частицы: скорость (%, 100 = обычная)", [25, 50, 75, 100, 150, 200], 100),
    particleSize: pSlider("Частицы: размер (%, 100 = обычный)", [50, 75, 100, 150, 200], 100),
    particleOpacity: pSlider("Частицы: непрозрачность (%)", [20, 40, 60, 80, 100], 80),
    particleWind: pSelect("Частицы: ветер", [
        ["-80", "Сильный ветер влево"],
        ["-40", "Лёгкий ветер влево"],
        ["0", "Без ветра"],
        ["40", "Лёгкий ветер вправо"],
        ["80", "Сильный ветер вправо"]
    ], "0"),
    particleColor: {
        type: OptionType.STRING as const,
        description: "Частицы: свой цвет, например #ffffff (пусто = родные цвета выбранного типа)",
        default: "",
        onChange: () => refreshParticles()
    },
    particleRate: pSelect("Частицы: частота кадров", [
        ["0", "Как у монитора (самое плавное)"],
        ["60", "60 кадров/с"],
        ["30", "30 кадров/с (экономнее, но с рывками)"]
    ], "0"),
    particleLayer: pSelect("Частицы: где рисовать", [
        ["top", "Поверх всего"],
        ["under", "Под окнами и меню"]
    ], "top"),
    particleFrost: pToggle("Частицы: морозная кайма по краям экрана (для зимы)", false),

    // ── частицы: производительность ──
    particleDetail: pSelect("Частицы: чёткость картинки (ниже = меньше нагрузка)", [
        ["low", "Экономно"],
        ["normal", "Обычная"],
        ["high", "Максимальная (грузит сильнее)"]
    ], "low"),
    particlePauseBlur: pToggle("Частицы: ставить на паузу, пока окно Discord не в фокусе (например, когда ты в игре)", true),
    particleAuto: pToggle("Частицы: автоматически уменьшать количество, если начинает тормозить", true)
});

function getClickSettings(): ClickSettings {
    const s = settings.store;
    return {
        enabled: !!s.clickEnabled,
        type: String(s.clickType),
        count: Number(s.clickCount) || 12,
        size: Number(s.clickSize) || 100,
        speed: Number(s.clickSpeed) || 100,
        duration: Number(s.clickDuration) || 700,
        gravity: String(s.clickGravity),
        color: String(s.clickColor ?? "").trim(),
        ring: !!s.clickRing,
        button: String(s.clickButton),
        where: String(s.clickWhere),
        performance: String(s.clickPerformance)
    };
}

function getParticleSettings(): ParticleSettings {
    const s = settings.store;
    return {
        enabled: !!s.particlesEnabled,
        type: String(s.particleType),
        count: Number(s.particleCount) || 0,
        speed: Number(s.particleSpeed) || 100,
        size: Number(s.particleSize) || 100,
        wind: Number(s.particleWind) || 0,
        opacity: Number(s.particleOpacity) || 80,
        color: String(s.particleColor ?? "").trim(),
        fps: Number(s.particleRate) || 0,
        layer: String(s.particleLayer),
        frost: !!s.particleFrost,
        quality: String(s.particleDetail),
        pauseBlur: !!s.particlePauseBlur,
        auto: !!s.particleAuto
    };
}

// ───────────────────────────── генерация CSS ─────────────────────────────

function keyframesCss(name: string, frames: Keyframe[]): string {
    const body = frames
        .map((f, i) => {
            const offset = (f.offset ?? i / (frames.length - 1)) * 100;
            const decl = Object.entries(f)
                .filter(([k]) => k !== "offset" && k !== "easing" && k !== "composite")
                .map(([k, v]) => `${k.replace(/[A-Z]/g, m => "-" + m.toLowerCase())}: ${v}`)
                .join("; ");
            return `${offset}% { ${decl} }`;
        })
        .join("\n");
    return `@keyframes ${name} {\n${body}\n}`;
}

// Иконки при анимации выезжают за пределы своей «ячейки» (увеличение, Dock-сдвиг). Если у ячейки или
// у любой обёртки над ней (кроме самой прокручиваемой области) стоит overflow: hidden, иконка обрезается
// до узкой полоски. Поэтому снимаем обрезку; заодно запрещаем ячейкам сжиматься по высоте.
const SERVER_FIX_CSS = `
[data-ha-cell] {
    flex-shrink: 0 !important;
}
[data-ha-cell],
[data-ha-wrap] {
    overflow: visible !important;
    contain: none !important;
}
/* Весь список серверов — отдельный «слой»: любые z-index внутри него (увеличенные иконки, значки, пилюля)
   остаются внутри и никогда не перекрывают подсказки, всплывающие окна, меню и панель пользователя. */
[data-list-id="guildsnav"] {
    isolation: isolate;
}
/* «пилюля» (индикатор новых сообщений) выше увеличенных иконок и значков соседей — но только внутри списка */
[data-ha-pill] {
    z-index: 300 !important;
}
[data-ha-pill][data-ha-static] {
    position: relative !important;
}`;

// Dock: transform каждой иконки пишется из JS прямо в style (см. dockFrame), плавность даёт пружина в JS,
// поэтому CSS-переходы на этих элементах отключены.
const DOCK_CSS = `
[data-ha-mover] {
    transition: none !important;
}`;

const NOT_SCROLLING = ":root:not(.ha-scrolling)";

// roots — элементы, на которые наводят курсор. Они сами НЕ двигаются, поэтому хитбокс стоит на месте
// (нет «дёрганья» на краю), а анимируется только их содержимое (аватарка, ник, иконки...).
// mode "self" — двигать сам элемент (нужно только для аватарок в чате).
function hoverRule(roots: string[], anim: string, mode: "children" | "self" = "children", child = "*"): string {
    if (!roots.length) return "";

    // Без :has() — он заставляет браузер пересчитывать стили при каждом изменении списка (а при прокрутке
    // строки постоянно создаются и удаляются). Hover-эффекты не включаем, пока идёт прокрутка (класс ha-scrolling),
    // иначе строки, пролетающие под курсором, запускают сотни анимаций и роняют fps.
    const animated = mode === "self"
        ? roots
        : roots.map(r => `${r} > ${child}`);
    const hovered = mode === "self"
        ? roots.map(r => `${NOT_SCROLLING} ${r}:hover`)
        : roots.map(r => `${NOT_SCROLLING} ${r}:hover > ${child}`);

    const base = animated.join(",\n");
    const hover = hovered.join(",\n");

    if (anim in HOVER_TRANSITIONS) {
        return `
${base} {
    transition: transform var(--ha-dur) ${HOVER_EASE},
                filter var(--ha-dur) ease-out,
                background-color .1s linear,
                border-radius .15s ease-out,
                opacity .15s ease !important;
}
${hover} {
    ${HOVER_TRANSITIONS[anim]} !important;
}`;
    }

    return `
${hover} {
    animation: ha-hover-${anim} var(--ha-dur) ease-in-out 1 !important;
}`;
}

// Серверы (не Dock): двигаются все элементы с data-ha-mover (иконка + красные/голосовые значки), а не только
// прямые дети ячейки. У каждого общая точка вращения/масштаба (центр иконки, см. fixOrigins), поэтому значки
// остаются на своих местах относительно иконки.
function serverRule(anim: string): string {
    if (anim in HOVER_TRANSITIONS) {
        return `
[data-ha-mover] {
    transition: transform var(--ha-dur) ${HOVER_EASE},
                filter var(--ha-dur) ease-out,
                opacity .15s ease !important;
}
${NOT_SCROLLING} [data-ha-cell]:hover [data-ha-mover] {
    ${HOVER_TRANSITIONS[anim]} !important;
}`;
    }

    return `
${NOT_SCROLLING} [data-ha-cell]:hover [data-ha-mover] {
    animation: ha-hover-${anim} var(--ha-dur) ease-in-out 1 !important;
}`;
}

function buildCss(): string {
    const s = settings.store;
    const parts: string[] = [];
    const glow = (s.glowColor || "#5865f2").replace(/[;{}<>]/g, "");

    parts.push(`:root {
    --ha-dur: ${s.hoverSpeed}ms;
    --ha-i: ${s.hoverIntensity / 10};
    --ha-glow: ${glow};
    --ha-open-dur: ${s.openSpeed}ms;
}`);

    // расстояние между иконками серверов
    if (s.serverSpacing > 0) {
        parts.push(`[data-ha-cell] { margin-top: ${s.serverSpacing}px !important; }`);
    }

    // наведение
    if (s.hoverEnabled) {
        parts.push(HOVER_KEYFRAMES_CSS);

        const server: string[] = [];
        const list: string[] = []; // контакты, вкладки, голос, каналы... — двигается вся строка (аватарка + ник)
        if (s.animateServers) {
            server.push(...TARGETS.servers);
        }
        if (s.animateFriends) list.push(...TARGETS.friends);
        if (s.animateDms) list.push(...TARGETS.dms);
        if (s.animateVoice) list.push(...TARGETS.voice);
        if (s.animateMembers) list.push(...TARGETS.members);
        if (s.animateChannels) list.push(...TARGETS.channels);
        if (s.animateSettingsTabs) list.push(...TARGETS.settingsTabs);
        if (s.animateButtons) list.push(...TARGETS.buttons);

        if (s.serverAnimation === "dock") {
            if (server.length) parts.push(DOCK_CSS);
        } else {
            if (server.length) parts.push(serverRule(s.serverAnimation));
        }
        if (server.length) parts.push(SERVER_FIX_CSS);
        if (server.length && s.serverAnimation !== "dock") {
            // наведённая иконка рисуется поверх соседних, чтобы они её не перекрывали.
            // position: relative ставим ТОЛЬКО тем, у кого он static: у значков он absolute, и если его
            // перебить, значок «слетает» со своего места.
            parts.push(`
[data-ha-cell]:hover [data-ha-mover] { z-index: 20; }
[data-ha-cell]:hover [data-ha-mover]:is([class*="Badge"], [class*="badge"]) { z-index: 21; }
[data-ha-cell]:hover [data-ha-mover][data-ha-static] { position: relative; }`);
        }
        parts.push(hoverRule(list, s.listAnimation));
        if (s.animateChatAvatars) parts.push(hoverRule(CHAT_AVATARS, s.listAnimation, "self"));
    }

    parts.push(`${DECORATED} { pointer-events: none !important; }`);

    // открытие окон
    if (s.openEnabled) {
        const name = OPEN[s.openAnimation] ? s.openAnimation : "zoom";
        parts.push(keyframesCss(`ha-open-${name}`, OPEN[name]));

        const sel: string[] = [];
        if (s.openModals) sel.push('[aria-modal="true"]');
        if (s.openPopouts) sel.push('[class*="userPopoutOuter"]', '[class*="popout_"]');
        if (s.openMenus) sel.push('[role="menu"]');
        // Окно настроек — огромный блок: масштаб/сдвиг заставляет браузер перерисовывать его целиком, поэтому
        // в облегчённом режиме для него только прозрачность (она считается на видеокарте и почти бесплатна)
        const lite = !!s.openLiteBig;
        if (s.openSettingsWindow && !lite) sel.push('[class*="standardSidebarView"]');

        if (sel.length) {
            parts.push(`
${sel.join(",\n")} {
    animation: ha-open-${name} var(--ha-open-dur) ${OPEN_EASE} backwards !important;
}`);
        }
        if (s.openSettingsWindow && lite) {
            parts.push(`@keyframes ha-open-lite { from { opacity: 0; } to { opacity: 1; } }
[class*="standardSidebarView"] {
    animation: ha-open-lite calc(var(--ha-open-dur) * 0.7) ease-out backwards !important;
}`);
        }
        if (s.openMenus) parts.push(`[role="menu"] { transform-origin: top left; }`);
    }

    return parts.join("\n");
}

let styleEl: HTMLStyleElement | null = null;

function updateStyle(): void {
    if (!styleEl) return;
    styleEl.textContent = buildCss();
}

// ───────────────────────────── разметка ячеек серверов ─────────────────────────────

let tagTimer: number | undefined;

// «Ячейка» сервера — ближайший предок иконки, внутри которого лежит только этот один сервер
// (обычно это обёртка вместе с «пилюлей»). Ищем её по структуре, а не по названиям классов.
const GUILD_ITEM = '[data-list-item-id^="guildsnav___"]';
const CELL_STOP = '[data-list-id="guildsnav"], nav, [class*="scroller"]';

let originsDirty = true; // нужно ли заново замерить центры иконок
let needsMeasure = true; // нужно ли заново замерить положение ячеек для Dock

// Храним только узлы, размеченные самим плагином. Так повторная разметка не сканирует весь Discord DOM.
const trackedAttrs = new Map<string, Set<HTMLElement>>();
let taggedCells = new Set<HTMLElement>();

function syncAttr(attr: string, wanted: Set<HTMLElement>): boolean {
    let changed = false;
    const previous = trackedAttrs.get(attr) ?? new Set<HTMLElement>();
    for (const el of previous) {
        if (!wanted.has(el)) {
            el.removeAttribute(attr);
            if (attr === "data-ha-mover") el.style.transformOrigin = "";
            changed = true;
        }
    }
    for (const el of wanted) {
        if (!el.hasAttribute(attr)) {
            el.setAttribute(attr, "");
            changed = true;
        }
    }
    trackedAttrs.set(attr, wanted);
    return changed;
}

const PILL = '[class*="pill"]';
const BADGE = '[class*="Badge"], [class*="badge"]';

function cellItem(cell: HTMLElement): HTMLElement | null {
    return cell.matches(GUILD_ITEM) ? cell : cell.querySelector<HTMLElement>(GUILD_ITEM);
}

// «static» ли position у элемента (запоминаем при первой встрече, пока мы сами ещё ничего не меняли).
const staticCache = new WeakMap<HTMLElement, boolean>();
function isStatic(el: HTMLElement): boolean {
    let v = staticCache.get(el);
    if (v === undefined) {
        v = getComputedStyle(el).position === "static";
        staticCache.set(el, v);
    }
    return v;
}

// «Пилюля» — белая полоска/точка слева, показывающая новые сообщения. Настоящая — та, что не содержит иконку
// и не лежит внутри неё.
function findPill(cell: HTMLElement): HTMLElement | null {
    const item = cellItem(cell);
    return Array.from(cell.querySelectorAll<HTMLElement>(PILL))
        .find(p => !(item && (p.contains(item) || item.contains(p)))) ?? null;
}

// Что именно двигается вместе с иконкой: всё внутри ячейки, кроме «пилюли» (белой полоски слева) и её
// предков. То есть иконка, значки (счётчик упоминаний, голос и т.п.) — независимо от того, как они вложены.
// Вложенные друг в друга элементы не берём, чтобы transform не применился дважды.
function getMovers(cell: HTMLElement): HTMLElement[] {
    const pill = findPill(cell);

    const out: HTMLElement[] = [];
    const walk = (node: HTMLElement) => {
        for (const k of Array.from(node.children) as HTMLElement[]) {
            if (k === pill || k.matches(PILL)) continue;
            if (pill && k.contains(pill)) walk(k); // на пути к пилюле — спускаемся и берём «соседей»
            else out.push(k);
        }
    };
    walk(cell);

    // страховка: значки по названию класса, если они вдруг оказались вне найденных элементов
    cell.querySelectorAll<HTMLElement>(BADGE).forEach(b => {
        if (b.matches(PILL) || (pill && (pill.contains(b) || b.contains(pill)))) return;
        if (out.some(m => m.contains(b))) return;
        out.push(b);
    });

    return out.filter(a => !out.some(b => b !== a && b.contains(a)));
}

// Размечает ячейки серверов (data-ha-cell), обёртки над ними (data-ha-wrap, с них снимается обрезка)
// и двигающиеся элементы (data-ha-mover). Возвращает true, если разметка изменилась.
function tagCells(): boolean {
    const list = document.querySelector<HTMLElement>('[data-list-id="guildsnav"]');
    if (!list) {
        taggedCells = new Set();
        const a = syncAttr("data-ha-cell", new Set());
        const b = syncAttr("data-ha-wrap", new Set());
        const c = syncAttr("data-ha-mover", new Set());
        const d = syncAttr("data-ha-static", new Set());
        const e = syncAttr("data-ha-pill", new Set());
        return a || b || c || d || e;
    }

    const items = Array.from(list.querySelectorAll<HTMLElement>(GUILD_ITEM));
    const descendantCounts = new Map<HTMLElement, number>();
    for (const item of items) {
        let parent = item.parentElement;
        for (let i = 0; i < 14 && parent && !parent.matches(CELL_STOP); i++, parent = parent.parentElement) {
            descendantCounts.set(parent, (descendantCounts.get(parent) ?? 0) + 1);
        }
    }

    const cells = new Set<HTMLElement>();
    const wraps = new Set<HTMLElement>();
    for (const item of items) {
        let cell = item;
        for (let i = 0; i < 14; i++) {
            const parent = cell.parentElement;
            if (!parent || parent.matches(CELL_STOP) || (descendantCounts.get(parent) ?? 0) > 1) break;
            cell = parent;
        }
        cells.add(cell);
    }

    cells.forEach(cell => {
        let parent = cell.parentElement;
        for (let i = 0; i < 8 && parent && parent !== document.body && !parent.matches(CELL_STOP); i++) {
            wraps.add(parent);
            parent = parent.parentElement;
        }
    });

    const movers = new Set<HTMLElement>();
    const statics = new Set<HTMLElement>();
    const pills = new Set<HTMLElement>();
    cells.forEach(cell => {
        getMovers(cell).forEach(m => {
            movers.add(m);
            if (isStatic(m)) statics.add(m);
        });

        const pill = findPill(cell);
        if (pill) {
            pills.add(pill);
            if (isStatic(pill)) statics.add(pill);
            for (let p = pill.parentElement; p && p !== cell; p = p.parentElement) wraps.add(p);
        }
    });

    taggedCells = cells;
    const a = syncAttr("data-ha-cell", cells);
    const b = syncAttr("data-ha-wrap", wraps);
    const c = syncAttr("data-ha-mover", movers);
    const d = syncAttr("data-ha-static", statics);
    const e = syncAttr("data-ha-pill", pills);
    return a || b || c || d || e;
}
function untagCells(): void {
    for (const el of trackedAttrs.get("data-ha-mover") ?? []) {
        el.style.transformOrigin = "";
        el.style.transform = "";
        el.style.zIndex = "";
        el.style.willChange = "";
        if (prepared.get(el)) el.style.position = "";
        prepared.delete(el);
    }
    syncAttr("data-ha-cell", new Set());
    syncAttr("data-ha-wrap", new Set());
    syncAttr("data-ha-mover", new Set());
    syncAttr("data-ha-static", new Set());
    syncAttr("data-ha-pill", new Set());
    taggedCells.clear();
}

// Точка, вокруг которой увеличивается иконка, — ровно центр самой иконки (а не центр обёртки, у которой
// могут быть отступы и значки). Считаем в пикселях относительно каждого дочернего элемента ячейки.
// Вызывается только при смене разметки (не каждую секунду), чтобы не вызывать лишние пересчёты вёрстки.
// Возвращает true, если замер выполнен.
function fixOrigins(): boolean {
    // во время наведения/Dock прямоугольники искажены transform-ом — повторим позже
    if (dockStates.some(st => st.active) || Array.from(taggedCells).some(cell => cell.matches(":hover"))) return false;

    const rects: { child: HTMLElement; cx: number; cy: number; }[] = [];

    // сначала читаем всё, потом пишем — чтобы не провоцировать лишние пересчёты вёрстки
    taggedCells.forEach(cell => {
        const item = cellItem(cell);
        if (!item) return;
        const ir = item.getBoundingClientRect();
        if (!ir.width || !ir.height) return;
        const cx = ir.left + ir.width / 2;
        const cy = ir.top + ir.height / 2;

        cell.querySelectorAll<HTMLElement>("[data-ha-mover]").forEach(child => rects.push({ child, cx, cy }));
    });

    const origins = rects.map(({ child, cx, cy }) => {
        const r = child.getBoundingClientRect();
        return `${(cx - r.left).toFixed(1)}px ${(cy - r.top).toFixed(1)}px`;
    });
    rects.forEach(({ child }, i) => {
        if (child.style.transformOrigin !== origins[i]) child.style.transformOrigin = origins[i];
    });
    return true;
}

// ───────────────────────────── Dock (как в macOS) ─────────────────────────────
//
// Для каждой иконки по расстоянию T от курсора:
//   масштаб  s(T) = 1 + extra * cos²(π·T / 2R)   при T < R,
//   сдвиг    = интеграл (s − 1) от 0 до T, дальше плавно сходит на нет на отрезке 3R.
// Сдвиг нужен, чтобы увеличенные иконки раздвигали соседей и не наползали друг на друга.
//
// Плавность: масштаб и сдвиг каждой иконки движутся к целевому значению по ПРУЖИНЕ (с демпфированием).
// В отличие от простого экспоненциального сглаживания, у пружины скорость нарастает постепенно, поэтому
// старт и остановка движения мягкие, а не «щелчком».
//
// Почему это не лагает:
//  • положение ячеек замеряется только при входе курсора, прокрутке и смене списка, а не в каждом кадре;
//  • в кадре — только арифметика и запись transform у тех иконок, значения которых реально изменились;
//  • CSS-переходы на этих элементах отключены (они перезапускались бы каждый кадр);
//  • цикл сам останавливается, когда все иконки на месте.

interface DockState {
    cell: HTMLElement;
    kids: HTMLElement[];
    center: number;   // координата центра ячейки по вертикали (в окне)
    s: number;        // текущий масштаб
    y: number;        // текущий сдвиг
    vs: number;       // скорость изменения масштаба (1/с)
    vy: number;       // скорость сдвига (px/с)
    key: string;      // последнее записанное значение (чтобы не писать одно и то же)
    active: boolean;  // выставлен ли сейчас transform
    badges: boolean[]; // какие из kids — значки (считаем один раз, а не matches() на каждом кадре)
    z: number;        // последний выставленный z-index (меняем только когда он реально меняется)
}

let dockEl: Element | null = null;
let dockRaf = 0;
let dockY = 0;
let dockHover = false;
let dockLast = 0; // время прошлого кадра; 0 = цикл только что запущен
let dockMap = new Map<HTMLElement, DockState>();
let dockStates: DockState[] = [];

function dockActive(): boolean {
    const s = settings.store;
    return s.hoverEnabled && s.animateServers && s.serverAnimation === "dock";
}

// элементы, которым мы уже выставили will-change (значение — ставили ли мы им position: relative)
const prepared = new WeakMap<HTMLElement, boolean>();

// Иконка вернулась «на место»: сбрасываем только transform/z-index. Слой на видеокарте (will-change) оставляем,
// пока курсор над списком: иначе каждая иконка, в чей радиус заходит курсор, заново создавала бы слой посреди
// движения мыши — отсюда «подлагивания» при проведении по серверам.
function releaseKid(kid: HTMLElement): void {
    kid.style.transform = "";
    kid.style.zIndex = "";
}

function fullRelease(kid: HTMLElement): void {
    releaseKid(kid);
    kid.style.willChange = "";
    if (prepared.get(kid)) kid.style.position = "";
    prepared.delete(kid);
}

// Слой создаётся только для детей конкретной анимируемой ячейки; весь список серверов заранее не продвигаем.
function promoteKid(kid: HTMLElement): void {
    if (prepared.has(kid)) return;
    const wasStatic = isStatic(kid);
    if (wasStatic) kid.style.position = "relative";
    kid.style.willChange = "transform";
    prepared.set(kid, wasStatic);
}

function promoteState(st: DockState): void {
    for (const kid of st.kids) promoteKid(kid);
}

// Заранее готовим только иконки в зоне действия Dock (не весь список серверов).
function promoteNear(radius: number): void {
    for (const st of dockStates) {
        if (Math.abs(st.center - dockY) < radius * 4) promoteState(st);
    }
}

function demoteAll(): void {
    for (const st of dockStates) for (const kid of st.kids) if (prepared.has(kid)) fullRelease(kid);
}

function clearState(st: DockState): void {
    st.s = 1;
    st.y = 0;
    st.vs = 0;
    st.vy = 0;
    st.key = "";
    st.z = 0;
    if (!st.active) return;
    for (const kid of st.kids) releaseKid(kid);
    st.active = false;
}

function resetDock(): void {
    dockStates.forEach(clearState);
    demoteAll();
}

function dockShift(T: number, R: number): number {
    if (T <= R) return T / 2 + (R / (2 * Math.PI)) * Math.sin((Math.PI * T) / R);
    const W = 3 * R;
    if (T >= R + W) return 0;
    return (R / 2) * (1 + Math.cos((Math.PI * (T - R)) / W)) / 2;
}

function measureDock(): void {
    // все чтения подряд, без записи стилей между ними
    const next = new Map<HTMLElement, DockState>();
    taggedCells.forEach(cell => {
        const r = cell.getBoundingClientRect();
        const st = dockMap.get(cell) ?? { cell, kids: [], center: 0, s: 1, y: 0, vs: 0, vy: 0, key: "", active: false, badges: [], z: 0 };
        st.center = r.top + r.height / 2;

        const kids = Array.from(cell.querySelectorAll<HTMLElement>("[data-ha-mover]"));
        const same = kids.length === st.kids.length && kids.every((k, i) => k === st.kids[i]);
        if (!same) {
            // появился/пропал значок или Discord перерисовал элемент — отпускаем старые и заново применяем transform
            for (const kid of st.kids) if (!kids.includes(kid)) fullRelease(kid);
            st.kids = kids;
            st.badges = kids.map(k => k.matches(BADGE));
            st.key = "";
            st.z = 0;
        }
        next.set(cell, st);
    });
    dockMap.forEach((st, cell) => {
        if (!next.has(cell)) {
            clearState(st);
            for (const kid of st.kids) fullRelease(kid);
        }
    });
    dockMap = next;
    dockStates = Array.from(next.values());
}

function writeState(st: DockState): void {
    const rest = st.s === 1 && st.y === 0;
    const key = rest ? "" : `${st.y.toFixed(2)}|${st.s.toFixed(3)}`;
    if (key === st.key) return;
    st.key = key;

    if (rest) {
        clearState(st);
        return;
    }

    const transform = `translate3d(0, ${st.y.toFixed(2)}px, 0) scale(${st.s.toFixed(3)})`;

    // z-index меняем крупными шагами (0.1 масштаба), а не каждый кадр: каждая смена z-index заставляет браузер
    // заново пересобирать порядок слоёв
    const zn = Math.round(st.s * 10);
    const zChanged = zn !== st.z || !st.active;
    st.z = zn;

    // Подготавливаем только детей изменяемой ячейки, а не все серверы сразу.
    promoteState(st);
    for (let i = 0; i < st.kids.length; i++) {
        const kid = st.kids[i];
        const style = kid.style;
        style.transform = transform;
        if (zChanged) style.zIndex = String(st.badges[i] ? zn + 1 : zn); // значки рисуются выше своей иконки
    }
    st.active = true;
}

function dockFrame(time: number): void {
    dockRaf = 0;
    if (document.hidden) {
        dockHover = false;
        dockLast = 0;
        resetDock();
        return;
    }
    if (!dockActive()) return;

    const s = settings.store;
    if (needsMeasure) {
        measureDock();
        needsMeasure = false;
        if (dockHover) promoteNear(s.dockRange); // заранее готовим только соседние с курсором иконки
    }


    const R = s.dockRange;
    const extra = 0.4 * (s.hoverIntensity / 10);

    // Шаг времени в секундах. Первый кадр после простоя считаем как 1/60 с — иначе из-за «пропущенного»
    // времени иконки делали бы резкий прыжок в самом начале движения.
    const dt = dockLast ? Math.min(0.033, (time - dockLast) / 1000) : 1 / 60;
    dockLast = time;

    // Пружина: жёсткость K задаёт скорость, демпфирование C чуть меньше критического (почти без отскока).
    // dockSmooth: 1 → быстро и отзывчиво, 5 → медленно и мягко.
    const smooth = Math.min(5, Math.max(1, s.dockSmooth || 3));
    const K = 700 / (smooth + 1);
    const C = 2 * Math.sqrt(K) * 0.92;

    let moving = false;
    for (const st of dockStates) {
        let targetS = 1;
        let targetY = 0;

        if (dockHover) {
            const u = st.center - dockY;
            const T = Math.abs(u);
            if (T < R * 4) {
                if (T < R) targetS = 1 + extra * Math.cos((Math.PI * T) / (2 * R)) ** 2;
                targetY = Math.sign(u) * extra * dockShift(T, R);
            }
        }

        // полунеявный метод Эйлера: стабилен при наших K и dt ≤ 33 мс
        st.vs += ((targetS - st.s) * K - st.vs * C) * dt;
        st.vy += ((targetY - st.y) * K - st.vy * C) * dt;
        st.s += st.vs * dt;
        st.y += st.vy * dt;

        if (
            Math.abs(targetS - st.s) < 0.0015 && Math.abs(st.vs) < 0.02 &&
            Math.abs(targetY - st.y) < 0.04 && Math.abs(st.vy) < 0.5
        ) {
            st.s = targetS;
            st.y = targetY;
            st.vs = 0;
            st.vy = 0;
        } else {
            moving = true;
        }
        writeState(st);
        if (dockHover && !st.active && Math.abs(st.center - dockY) >= R * 4) {
            for (const kid of st.kids) if (prepared.has(kid)) fullRelease(kid);
        }
    }

    if (moving) dockRaf = requestAnimationFrame(dockFrame);
    else if (!dockHover) demoteAll(); // курсор ушёл и всё улеглось — освобождаем память видеокарты
}

function scheduleDock(): void {
    if (dockRaf) return;
    dockLast = 0; // цикл запускается заново — шаг времени посчитаем с нуля
    dockRaf = requestAnimationFrame(dockFrame);
}

function onDockMove(e: MouseEvent): void {
    dockY = e.clientY;
    if (!dockHover) {
        dockHover = true;
        needsMeasure = true;
    }
    scheduleDock();
}

function onDockLeave(): void {
    dockHover = false;
    scheduleDock();
}

function onDockScroll(): void {
    needsMeasure = true;
    if (dockHover) scheduleDock();
}

function onDockResize(): void {
    needsMeasure = true;
}

function detachDock(): void {
    if (!dockEl) return;
    dockEl.removeEventListener("mousemove", onDockMove as EventListener);
    dockEl.removeEventListener("mouseleave", onDockLeave);
    dockEl.removeEventListener("scroll", onDockScroll, true);
    window.removeEventListener("resize", onDockResize);
    dockEl = null;
}

function syncDock(): void {
    const list = dockActive() ? document.querySelector('[data-list-id="guildsnav"]') : null;
    if (list === dockEl) return;

    detachDock();
    dockEl = list;
    if (dockEl) {
        dockEl.addEventListener("mousemove", onDockMove as EventListener, { passive: true });
        dockEl.addEventListener("mouseleave", onDockLeave);
        dockEl.addEventListener("scroll", onDockScroll, true);
        window.addEventListener("resize", onDockResize);
        needsMeasure = true;
    } else {
        dockHover = false;
        resetDock();
        dockMap.clear();
        dockStates = [];
    }
}

function stopDock(): void {
    if (dockRaf) cancelAnimationFrame(dockRaf);
    dockRaf = 0;
    dockHover = false;
    detachDock();
    resetDock();
    dockMap.clear();
    dockStates = [];
}

// Новые/переставленные серверы подхватываются раз в секунду (это только запросы к DOM, без замеров вёрстки)
let guildObserver: MutationObserver | null = null;
let observedList: Element | null = null;
let retagTimer: number | undefined;

function retag(): void {
    // MutationObserver срабатывает и при перестановке уже размеченных серверов: состав узлов не меняется,
    // но их координаты меняются. Поэтому после любого изменения списка пересчитываем геометрию.
    tagCells();
    originsDirty = true;
    needsMeasure = true;
    if (dockHover) scheduleDock();
    if (fixOrigins()) originsDirty = false;
}

function scheduleRetag(): void {
    if (retagTimer !== undefined) return;
    retagTimer = window.setTimeout(() => {
        retagTimer = undefined;
        retag();
    }, 200);
}

function stopObserver(): void {
    guildObserver?.disconnect();
    guildObserver = null;
    observedList = null;
    if (retagTimer !== undefined) window.clearTimeout(retagTimer);
    retagTimer = undefined;
}

// Раз в полторы секунды проверяем только наличие списка серверов. Сама разметка пересчитывается
// только при изменениях внутри этого списка, а не при изменениях всего Discord DOM.
function tick(): void {
    if (document.hidden) return; // окно свёрнуто — ничего не проверяем
    const list = document.querySelector('[data-list-id="guildsnav"]');
    if (list !== observedList) {
        guildObserver?.disconnect();
        observedList = list;
        if (list) {
            guildObserver ??= new MutationObserver(scheduleRetag);
            guildObserver.observe(list, { childList: true, subtree: true });
        }
        retag();
    } else if (originsDirty) {
        if (fixOrigins()) originsDirty = false;
    }
    syncDock();
}

function onVisibilityChange(): void {
    if (document.hidden) {
        if (tagTimer !== undefined) window.clearInterval(tagTimer);
        tagTimer = undefined;
        stopObserver();
        if (dockRaf) cancelAnimationFrame(dockRaf);
        dockRaf = 0;
        dockHover = false;
        originsDirty = true;
        needsMeasure = true;
        resetDock();
        return;
    }
    tick();
    if (tagTimer === undefined) tagTimer = window.setInterval(tick, 1500);
}

// ───────────────────────────── анимация при переключении страниц ─────────────────────────────

function onNavigate(): void {
    const s = settings.store;
    if (!s.openEnabled || !s.openPages) return;

    requestAnimationFrame(() => requestAnimationFrame(() => {
        // «лёгкий» режим: для больших страниц — только плавное появление (opacity), без масштаба/сдвига
        const frames = s.openLiteBig ? OPEN.fade : (OPEN[s.openAnimation] ?? OPEN.zoom);
        document.querySelectorAll(PAGE_SELECTOR).forEach(el => {
            el.animate(frames, { duration: s.openLiteBig ? Math.min(s.openSpeed, 220) : s.openSpeed, easing: OPEN_EASE });
        });
    }));
}

// ───────────────────────────── анимация новых сообщений ─────────────────────────────

const recentNonces = new Set<string>(); // чтобы свою отправленную строку не анимировать дважды (временная → настоящая)
let messagesPlaying = 0;

function findMessageEl(channelId: string, messageId: string): HTMLElement | null {
    const byId = document.getElementById(`chat-messages-${channelId}-${messageId}`);
    if (byId) return byId;
    if (!/^\d+$/.test(messageId)) return null;
    return document.querySelector<HTMLElement>(`[id^="chat-messages-"][id$="-${messageId}"]`);
}

function animateMessage(channelId: string, messageId: string, tries: number): void {
    // сообщение рисуется React'ом не мгновенно — подождём несколько кадров, но не дольше ~0.2 с
    const el = findMessageEl(channelId, messageId);
    if (!el) {
        if (tries < 12 && SelectedChannelStore.getChannelId() === channelId) {
            requestAnimationFrame(() => animateMessage(channelId, messageId, tries + 1));
        }
        return;
    }

    const s = settings.store;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return; // за пределами экрана — незачем

    const frames = MESSAGE_ANIMS[s.messageAnimation] ?? MESSAGE_ANIMS.slideRight;
    messagesPlaying++;
    const anim = el.animate(frames, { duration: s.messageSpeed, easing: OPEN_EASE });
    const done = () => { messagesPlaying = Math.max(0, messagesPlaying - 1); };
    anim.onfinish = done;
    anim.oncancel = done;
}

function onMessageCreate(e: any): void {
    const s = settings.store;
    if (!s.messageEnabled || document.hidden) return; // окно свёрнуто — ничего не считаем

    const channelId: string | undefined = e?.channelId;
    const message = e?.message;
    if (!channelId || !message?.id || e.isPushNotification) return;

    // только чат, который открыт прямо сейчас
    if (channelId !== SelectedChannelStore.getChannelId()) return;

    if (message.nonce) {
        if (recentNonces.has(message.nonce)) return;
        recentNonces.add(message.nonce);
        if (recentNonces.size > 50) {
            const first = recentNonces.values().next().value;
            if (first !== undefined) recentNonces.delete(first);
        }
    }

    if (!s.messageOwn && message.author?.id === UserStore.getCurrentUser()?.id) return;

    // при потоке сообщений (спам) не анимируем всё подряд, чтобы не просаживать fps
    if (messagesPlaying >= 6) return;

    animateMessage(channelId, message.id, 0);
}

// ───────────────────────────── «идёт прокрутка» ─────────────────────────────
// Пока что-то прокручивается, hover-анимации выключены (см. NOT_SCROLLING). Через 120 мс после последнего
// события прокрутки включаются снова. Обработчик пассивный и очень лёгкий.

let scrollingTimer: number | undefined;

function stopScrollingClass(): void {
    document.documentElement.classList.remove("ha-scrolling");
}

function onAnyScroll(): void {
    const cl = document.documentElement.classList;
    if (!cl.contains("ha-scrolling")) cl.add("ha-scrolling");
    if (scrollingTimer !== undefined) window.clearTimeout(scrollingTimer);
    scrollingTimer = window.setTimeout(stopScrollingClass, 120);
}

// ───────────────────────────── плагин ─────────────────────────────

export default definePlugin({
    name: "HoverAnimations",
    description: "Плавные анимации наведения, новых сообщений и открытия окон. Фоновые и кликовые частицы выключены по умолчанию.",
    authors: [{ name: "You", id: 0n }],
    settings,

    start() {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.appendChild(styleEl);
        updateStyle();

        if (!document.hidden) {
            tick();
            tagTimer = window.setInterval(tick, 1500);
        }
        document.addEventListener("visibilitychange", onVisibilityChange);

        FluxDispatcher.subscribe("CHANNEL_SELECT", onNavigate);
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
        document.addEventListener("scroll", onAnyScroll, { capture: true, passive: true });

        startParticles(getParticleSettings);
        startClickEffects(getClickSettings);
    },

    stop() {
        stopParticles();
        stopClickEffects();
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", onNavigate);
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        document.removeEventListener("scroll", onAnyScroll, true);
        if (scrollingTimer !== undefined) window.clearTimeout(scrollingTimer);
        scrollingTimer = undefined;
        stopScrollingClass();
        stopObserver();
        recentNonces.clear();
        messagesPlaying = 0;

        if (tagTimer !== undefined) window.clearInterval(tagTimer);
        tagTimer = undefined;
        stopDock();
        untagCells();

        styleEl?.remove();
        styleEl = null;
    }
});